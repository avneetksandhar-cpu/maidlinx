/**
 * Unified, idempotent customer notifications (transactional only).
 *
 * Wraps the EXISTING provider stack — no new vendor:
 *   email → lib/email/booking-mail (payment/cancel/assignment) + lib/email/send (Resend)
 *   sms   → lib/sms/send (Twilio)
 *
 * Idempotency:
 *   - notification_deliveries.dedupe_key is UNIQUE (migration 056). A second enqueue with the
 *     same key never sends again once the row is `sent` or `skipped`.
 *   - Email sends also land in email_deliveries via rememberDelivery (dedupe_key `ops:<key>`),
 *     and an already-`accepted` email_deliveries row is treated as sent.
 *   - Retry only touches `failed` rows, and increments attempt_count.
 *
 * Provider env (RESEND_API_KEY + EMAIL_FROM, TWILIO_*) missing → the row is stored `failed`
 * with last_error `not_configured` so it can be retried once keys exist. Nothing is faked as sent.
 *
 * This module never sends promotional messages. Marketing-ish retention kinds are gated in
 * lib/notifications/retention.ts before they reach this transport.
 */
import { getSql } from "@/lib/neon";
import { publicOriginFromEnv } from "@/lib/email/origin";
import { wingmanEmailLayout } from "@/lib/email/templates";
import { mailConfigured, type MailResult } from "@/lib/email/send";
import { smsProviderConfigured } from "@/lib/sms/config";
import { isE164 } from "@/lib/sms/phone";
import type { SmsSendResult } from "@/lib/sms/send";

export const OPS_NOTIFY_KINDS = [
  "receipt",
  "fulfillment_update",
  "reminder",
  "cancellation",
  "meeting_instructions",
] as const;
export type OpsNotifyKind = (typeof OPS_NOTIFY_KINDS)[number];

/** Retention kinds ride the same transport; consent gating happens in retention.ts. */
export const RETENTION_NOTIFY_KINDS = [
  "retention_post_booking_followup",
  "retention_feedback_request",
  "retention_rebooking_cta",
] as const;
export type RetentionNotifyKind = (typeof RETENTION_NOTIFY_KINDS)[number];

export type NotificationKind = OpsNotifyKind | RetentionNotifyKind;
export type NotificationChannel = "email" | "sms";
export type NotificationStatus = "queued" | "sent" | "failed" | "skipped";

export const MAX_NOTIFICATION_ATTEMPTS = 5;

export type NotificationPayload = {
  subject?: string;
  title?: string;
  paragraphs?: string[];
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
  /** SMS body (also used as plain fallback). */
  body?: string;
  orderId?: string | null;
  requestId?: string | null;
  hostName?: string | null;
  experience?: string;
  whenMiami?: string;
  meetingPlace?: string;
  notes?: string;
};

export type NotificationRow = {
  id: string;
  channel: NotificationChannel;
  kind: NotificationKind;
  recipient: string;
  bookingId: string | null;
  userId: string | null;
  dedupeKey: string;
  status: NotificationStatus;
  attemptCount: number;
  lastError: string | null;
  payload: NotificationPayload;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EnqueueInput = {
  channel: NotificationChannel;
  kind: NotificationKind;
  recipient: string;
  bookingId?: string | null;
  userId?: string | null;
  /** Stable per logical message. Defaults to `<kind>:<channel>:<bookingId>`. */
  dedupeKey?: string;
  payload?: NotificationPayload;
  /** SMS only: caller attests booking_requests.sms_consent_at is set. */
  smsConsent?: boolean;
};

export type SendOutcome = { ok: true; providerId: string } | { ok: false; error: string };

export type NotificationStore = {
  /** INSERT … ON CONFLICT (dedupe_key) DO NOTHING; returns the winning row either way. */
  insertQueued(input: Required<Pick<EnqueueInput, "channel" | "kind" | "recipient" | "dedupeKey">> & {
    bookingId: string | null;
    userId: string | null;
    payload: NotificationPayload;
  }): Promise<{ row: NotificationRow; created: boolean }>;
  getById(id: string): Promise<NotificationRow | null>;
  update(
    id: string,
    patch: { status: NotificationStatus; lastError: string | null; attemptIncrement: boolean },
  ): Promise<NotificationRow | null>;
  listFailed(limit: number): Promise<NotificationRow[]>;
};

export type NotifyTransport = {
  /** Email through the existing stack. Must be safe to call twice for the same dedupeKey. */
  email(row: Pick<NotificationRow, "kind" | "recipient" | "bookingId" | "dedupeKey" | "payload">): Promise<MailResult>;
  sms(input: { to: string; body: string }): Promise<SmsSendResult>;
  emailConfigured(): boolean;
  smsConfigured(): boolean;
};

export type OpsNotifyDeps = { store: NotificationStore; transport: NotifyTransport };

export type DeliverResult = {
  id: string;
  status: NotificationStatus;
  duplicate: boolean;
  attemptCount: number;
  error: string | null;
};

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

export function isNotificationKind(value: string): value is NotificationKind {
  return (
    (OPS_NOTIFY_KINDS as readonly string[]).includes(value) ||
    (RETENTION_NOTIFY_KINDS as readonly string[]).includes(value)
  );
}

export function buildDedupeKey(kind: NotificationKind, channel: NotificationChannel, scope: string, discriminator?: string): string {
  return ["ops", kind, channel, scope, discriminator].filter((part) => part != null && part !== "").join(":");
}

/** Customer-safe copy. Never states availability, discounts or unverified facts. */
export function buildNotificationCopy(
  kind: NotificationKind,
  payload: NotificationPayload,
  origin = publicOriginFromEnv(),
): { subject: string; html: string; text: string; sms: string } {
  const bookingsUrl = payload.ctaUrl || `${origin}/bookings`;
  const experience = payload.experience?.trim();
  const when = payload.whenMiami?.trim();
  const base: Record<NotificationKind, { subject: string; title: string; paragraphs: string[]; cta: string }> = {
    receipt: {
      subject: "Wingman payment received",
      title: "Payment received",
      paragraphs: ["We received your payment. Open Bookings for your receipt and booking status."],
      cta: "Open bookings",
    },
    fulfillment_update: {
      subject: "Update on your Wingman booking",
      title: "Booking update",
      paragraphs: [
        payload.hostName
          ? `${payload.hostName} is assigned to your booking. Assignment is separate from confirmation.`
          : "There is an update on your booking. Open Bookings for the latest status.",
      ],
      cta: "Open bookings",
    },
    reminder: {
      subject: "Your Wingman booking is coming up",
      title: "Booking reminder",
      paragraphs: [
        [experience, when ? `${when} Miami` : null].filter(Boolean).join(" · ") || "Your booking is coming up.",
        "Open Bookings for the time and meeting place on your booking.",
      ],
      cta: "Open bookings",
    },
    cancellation: {
      subject: "Wingman booking cancelled",
      title: "Booking cancelled",
      paragraphs: [
        experience ? `${experience} was cancelled.` : "Your booking was cancelled.",
        "Open Bookings to see refund details recorded on your booking.",
      ],
      cta: "Open bookings",
    },
    meeting_instructions: {
      subject: "Meeting details for your Wingman booking",
      title: "Meeting details",
      paragraphs: [
        [experience, when ? `${when} Miami` : null].filter(Boolean).join(" · ") || "Your booking",
        payload.meetingPlace?.trim()
          ? `Meeting place: ${payload.meetingPlace.trim()}`
          : "Meeting place is on your booking page.",
        ...(payload.notes?.trim() ? [payload.notes.trim()] : []),
      ],
      cta: "Open bookings",
    },
    retention_post_booking_followup: {
      subject: "Your Wingman booking",
      title: "Your booking time has passed",
      paragraphs: ["Open the booking if you need the receipt or support."],
      cta: "Open bookings",
    },
    retention_feedback_request: {
      subject: "How was your Wingman night?",
      title: "Optional feedback",
      paragraphs: ["If the night happened, you can leave genuine feedback on the booking. Skip this if you would rather not."],
      cta: "Open bookings",
    },
    retention_rebooking_cta: {
      subject: "Another night with Wingman?",
      title: "When you want another night",
      paragraphs: ["Open Discover to see what is currently listed. This is optional. Availability is shown live in the app."],
      cta: "Open Discover",
    },
  };
  const spec = base[kind];
  const title = payload.title?.trim() || spec.title;
  const paragraphs = payload.paragraphs?.length ? payload.paragraphs : spec.paragraphs;
  const ctaUrl =
    payload.ctaUrl || (kind === "retention_rebooking_cta" ? `${origin}/discover` : bookingsUrl);
  const layout = wingmanEmailLayout({
    preheader: title,
    title,
    paragraphs,
    cta: { label: payload.ctaLabel || spec.cta, url: ctaUrl },
    footerNote: payload.footerNote,
  });
  const sms = payload.body?.trim() || [title, ...paragraphs.slice(0, 2), ctaUrl].join("\n");
  return { subject: payload.subject?.trim() || spec.subject, html: layout.html, text: layout.text, sms };
}

export function channelStatus(env: Record<string, string | undefined> = process.env) {
  return {
    email: Boolean(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim()),
    sms: smsProviderConfigured(env),
  };
}

// ---------------------------------------------------------------------------------------------
// Default store (Neon, server-privileged like retention_messages writers)
// ---------------------------------------------------------------------------------------------

type DbRow = {
  id: string;
  channel: NotificationChannel;
  kind: NotificationKind;
  recipient: string;
  booking_id: string | null;
  user_id: string | null;
  dedupe_key: string;
  status: NotificationStatus;
  attempt_count: number;
  last_error: string | null;
  payload: NotificationPayload | string | null;
  sent_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
};

function iso(value: string | Date | null): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

export function mapNotificationRow(row: DbRow): NotificationRow {
  let payload: NotificationPayload = {};
  if (typeof row.payload === "string") {
    try {
      payload = JSON.parse(row.payload) as NotificationPayload;
    } catch {
      payload = {};
    }
  } else if (row.payload) {
    payload = row.payload;
  }
  return {
    id: row.id,
    channel: row.channel,
    kind: row.kind,
    recipient: row.recipient,
    bookingId: row.booking_id,
    userId: row.user_id,
    dedupeKey: row.dedupe_key,
    status: row.status,
    attemptCount: Number(row.attempt_count) || 0,
    lastError: row.last_error,
    payload,
    sentAt: iso(row.sent_at),
    createdAt: iso(row.created_at) ?? "",
    updatedAt: iso(row.updated_at) ?? "",
  };
}

export function createNeonNotificationStore(): NotificationStore {
  return {
    async insertQueued(input) {
      const sql = getSql();
      const inserted = (await sql`
        INSERT INTO notification_deliveries (channel, kind, recipient, booking_id, user_id, dedupe_key, payload)
        VALUES (${input.channel}, ${input.kind}, ${input.recipient}, ${input.bookingId}, ${input.userId}::uuid,
                ${input.dedupeKey}, ${JSON.stringify(input.payload)}::jsonb)
        ON CONFLICT (dedupe_key) DO NOTHING
        RETURNING *
      `) as DbRow[];
      if (inserted[0]) return { row: mapNotificationRow(inserted[0]), created: true };
      const existing = (await sql`
        SELECT * FROM notification_deliveries WHERE dedupe_key = ${input.dedupeKey} LIMIT 1
      `) as DbRow[];
      return { row: mapNotificationRow(existing[0]), created: false };
    },
    async getById(id) {
      const rows = (await getSql()`SELECT * FROM notification_deliveries WHERE id = ${id}::uuid LIMIT 1`) as DbRow[];
      return rows[0] ? mapNotificationRow(rows[0]) : null;
    },
    async update(id, patch) {
      const rows = (await getSql()`
        UPDATE notification_deliveries
        SET status = ${patch.status},
            last_error = ${patch.lastError},
            attempt_count = attempt_count + ${patch.attemptIncrement ? 1 : 0},
            sent_at = CASE WHEN ${patch.status} = 'sent' THEN now() ELSE sent_at END,
            updated_at = now()
        WHERE id = ${id}::uuid AND status <> 'sent'
        RETURNING *
      `) as DbRow[];
      return rows[0] ? mapNotificationRow(rows[0]) : null;
    },
    async listFailed(limit) {
      const rows = (await getSql()`
        SELECT * FROM notification_deliveries
        WHERE status = 'failed' AND attempt_count < ${MAX_NOTIFICATION_ATTEMPTS}
        ORDER BY updated_at ASC
        LIMIT ${limit}
      `) as DbRow[];
      return rows.map(mapNotificationRow);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Default transport (existing booking-mail / send / sms)
// ---------------------------------------------------------------------------------------------

export function createDefaultTransport(): NotifyTransport {
  return {
    emailConfigured: mailConfigured,
    smsConfigured: smsProviderConfigured,
    async email(row) {
      const payload = row.payload;
      // Existing booking-mail helpers already dedupe against email_deliveries.
      if (row.kind === "receipt" && (payload.orderId || payload.requestId)) {
        const { notifyPaymentConfirmed } = await import("@/lib/email/booking-mail");
        return notifyPaymentConfirmed(payload.orderId ?? null, payload.requestId ?? null);
      }
      if (row.kind === "cancellation" && payload.requestId) {
        const { notifyBookingCancelled } = await import("@/lib/email/booking-mail");
        return (await notifyBookingCancelled(payload.requestId)) ?? { sent: false, reason: "provider_error" };
      }
      if (row.kind === "fulfillment_update" && payload.requestId && payload.hostName) {
        const { notifyAssignment } = await import("@/lib/email/booking-mail");
        return notifyAssignment(payload.requestId, payload.hostName);
      }
      // Everything else: shared layout + Resend, logged to email_deliveries.
      const [{ sendAccountEmail }, { rememberDelivery, deliveryStatus }, { getSql: sqlOf }] = await Promise.all([
        import("@/lib/email/send"),
        import("@/lib/email/deliver"),
        import("@/lib/neon"),
      ]);
      const emailKey = `ops:${row.dedupeKey}`;
      const prior = (await sqlOf()`
        SELECT id FROM email_deliveries WHERE dedupe_key = ${emailKey} AND status = 'accepted' LIMIT 1
      `) as Array<{ id: string }>;
      if (prior[0]) return { sent: true, messageId: "already_accepted" };
      const copy = buildNotificationCopy(row.kind, payload);
      const result = await sendAccountEmail({
        to: row.recipient,
        subject: copy.subject,
        text: copy.text,
        html: copy.html,
      });
      if (result.sent || deliveryStatus(result) !== "not_configured") {
        // Only log real attempts; not_configured must stay retryable without a stale unique row.
        await rememberDelivery({ kind: `ops_${row.kind}`, dedupeKey: emailKey, to: row.recipient, result }).catch(() => undefined);
      }
      return result;
    },
    async sms(input) {
      const { sendTransactionalSms } = await import("@/lib/sms/send");
      return sendTransactionalSms(input);
    },
  };
}

export function defaultDeps(): OpsNotifyDeps {
  return { store: createNeonNotificationStore(), transport: createDefaultTransport() };
}

// ---------------------------------------------------------------------------------------------
// Enqueue + send
// ---------------------------------------------------------------------------------------------

function validateEnqueue(input: EnqueueInput): string | null {
  if (!isNotificationKind(input.kind)) return "invalid_kind";
  if (input.channel !== "email" && input.channel !== "sms") return "invalid_channel";
  const to = input.recipient?.trim();
  if (!to) return "no_recipient";
  if (input.channel === "email" && !to.includes("@")) return "invalid_recipient";
  if (input.channel === "sms" && !isE164(to)) return "invalid_recipient";
  return null;
}

async function attemptSend(row: NotificationRow, deps: OpsNotifyDeps): Promise<SendOutcome> {
  try {
    if (row.channel === "email") {
      if (!deps.transport.emailConfigured()) return { ok: false, error: "not_configured" };
      const result = await deps.transport.email(row);
      if (result.sent) return { ok: true, providerId: result.messageId };
      return { ok: false, error: result.reason };
    }
    if (!deps.transport.smsConfigured()) return { ok: false, error: "not_configured" };
    const copy = buildNotificationCopy(row.kind, row.payload);
    const result = await deps.transport.sms({ to: row.recipient, body: copy.sms });
    if (result.sent) return { ok: true, providerId: result.providerId };
    return { ok: false, error: result.detail ?? result.reason };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message.slice(0, 180) : "send_error" };
  }
}

async function settle(row: NotificationRow, deps: OpsNotifyDeps): Promise<DeliverResult> {
  const outcome = await attemptSend(row, deps);
  const updated = await deps.store.update(row.id, {
    status: outcome.ok ? "sent" : "failed",
    lastError: outcome.ok ? null : outcome.error,
    attemptIncrement: true,
  });
  const final = updated ?? row;
  return {
    id: row.id,
    status: updated ? updated.status : row.status,
    duplicate: false,
    attemptCount: final.attemptCount,
    error: outcome.ok ? null : outcome.error,
  };
}

/**
 * Record + send one notification. Safe to call repeatedly with the same dedupeKey:
 * sent/skipped rows are never re-sent; failed rows are only re-attempted via retry*.
 */
export async function sendOpsNotification(input: EnqueueInput, deps: OpsNotifyDeps = defaultDeps()): Promise<DeliverResult> {
  const invalid = validateEnqueue(input);
  if (invalid) {
    return { id: "", status: "skipped", duplicate: false, attemptCount: 0, error: invalid };
  }
  const dedupeKey =
    input.dedupeKey ?? buildDedupeKey(input.kind, input.channel, input.bookingId ?? input.recipient);
  const { row, created } = await deps.store.insertQueued({
    channel: input.channel,
    kind: input.kind,
    recipient: input.recipient.trim(),
    bookingId: input.bookingId ?? null,
    userId: input.userId ?? null,
    dedupeKey,
    payload: input.payload ?? {},
  });

  if (!created && (row.status === "sent" || row.status === "skipped")) {
    return { id: row.id, status: row.status, duplicate: true, attemptCount: row.attemptCount, error: row.lastError };
  }
  if (!created && row.status === "failed") {
    // Duplicate enqueue does not silently retry; use retryNotification / operator retry.
    return { id: row.id, status: "failed", duplicate: true, attemptCount: row.attemptCount, error: row.lastError };
  }

  if (input.channel === "sms" && !input.smsConsent) {
    const updated = await deps.store.update(row.id, { status: "skipped", lastError: "no_consent", attemptIncrement: false });
    return { id: row.id, status: updated?.status ?? "skipped", duplicate: false, attemptCount: row.attemptCount, error: "no_consent" };
  }
  return settle(row, deps);
}

/** Retry one failed notification. Increments attempt_count; refuses non-failed rows and exhausted rows. */
export async function retryNotification(
  id: string,
  deps: OpsNotifyDeps = defaultDeps(),
): Promise<DeliverResult | { id: string; status: NotificationStatus | "missing"; refused: string }> {
  const row = await deps.store.getById(id);
  if (!row) return { id, status: "missing", refused: "not_found" };
  if (row.status !== "failed") return { id, status: row.status, refused: "not_failed" };
  if (row.attemptCount >= MAX_NOTIFICATION_ATTEMPTS) return { id, status: row.status, refused: "max_attempts" };
  return settle(row, deps);
}

export async function retryFailedNotifications(limit = 25, deps: OpsNotifyDeps = defaultDeps()) {
  const rows = await deps.store.listFailed(Math.max(1, Math.min(limit, 100)));
  const results: DeliverResult[] = [];
  for (const row of rows) {
    results.push(await settle(row, deps));
  }
  return results;
}

// ---------------------------------------------------------------------------------------------
// Booking-level convenience (resolves contacts; SMS only with recorded consent)
// ---------------------------------------------------------------------------------------------

export type BookingContact = {
  userId: string | null;
  email: string | null;
  smsE164: string | null;
  smsConsent: boolean;
  experience: string | null;
  whenMiami: string | null;
  orderId: string | null;
  isTestFixture: boolean;
};

export async function loadBookingContact(requestId: string): Promise<BookingContact | null> {
  const rows = (await getSql()`
    SELECT r.customer_id, u.email, r.customer_sms_e164, r.sms_consent_at, r.order_id,
           COALESCE(r.is_test_fixture, false) AS is_test_fixture,
           COALESCE(e.name, r.occasion) AS experience,
           NULLIF(concat_ws(' ', e.local_date::text, e.local_time_text), '') AS when_miami
    FROM booking_requests r
    LEFT JOIN auth_users u ON u.id = r.customer_id
    LEFT JOIN events e ON e.id = r.event_id
    WHERE r.id = ${requestId}::uuid
    LIMIT 1
  `) as Array<{
    customer_id: string | null;
    email: string | null;
    customer_sms_e164: string | null;
    sms_consent_at: string | null;
    order_id: string | null;
    is_test_fixture: boolean;
    experience: string | null;
    when_miami: string | null;
  }>;
  const row = rows[0];
  if (!row) return null;
  return {
    userId: row.customer_id,
    email: row.email,
    smsE164: row.customer_sms_e164,
    smsConsent: Boolean(row.sms_consent_at),
    experience: row.experience,
    whenMiami: row.when_miami,
    orderId: row.order_id,
    isTestFixture: row.is_test_fixture,
  };
}

/**
 * Fan a transactional message out to email (+ SMS when the customer consented at booking time).
 * `discriminator` distinguishes legitimately repeatable messages (e.g. a second fulfillment update).
 */
export async function notifyBooking(
  requestId: string,
  kind: OpsNotifyKind,
  extra: NotificationPayload & { discriminator?: string } = {},
  deps: OpsNotifyDeps = defaultDeps(),
  contact?: BookingContact | null,
): Promise<DeliverResult[]> {
  const resolved = contact === undefined ? await loadBookingContact(requestId) : contact;
  if (!resolved || resolved.isTestFixture) return [];
  const { discriminator, ...payloadExtra } = extra;
  const payload: NotificationPayload = {
    requestId,
    orderId: resolved.orderId,
    experience: resolved.experience ?? undefined,
    whenMiami: resolved.whenMiami ?? undefined,
    ...payloadExtra,
  };
  const results: DeliverResult[] = [];
  if (resolved.email) {
    results.push(
      await sendOpsNotification(
        {
          channel: "email",
          kind,
          recipient: resolved.email,
          bookingId: requestId,
          userId: resolved.userId,
          dedupeKey: buildDedupeKey(kind, "email", requestId, discriminator),
          payload,
        },
        deps,
      ),
    );
  }
  if (resolved.smsE164 && resolved.smsConsent) {
    results.push(
      await sendOpsNotification(
        {
          channel: "sms",
          kind,
          recipient: resolved.smsE164,
          bookingId: requestId,
          userId: resolved.userId,
          dedupeKey: buildDedupeKey(kind, "sms", requestId, discriminator),
          payload,
          smsConsent: true,
        },
        deps,
      ),
    );
  }
  return results;
}
