import { getSql } from "@/lib/neon";
import {
  adminBookingNoticeCopy,
  bookingConfirmationCopy,
  cancellationCopy,
  paymentConfirmationCopy,
  refundCopy,
  venueStatusCopy,
  wingmanEmailLayout,
  type BookingEmailDetails,
} from "@/lib/email/templates";
import { publicOriginFromEnv } from "@/lib/email/origin";
import { rememberDelivery } from "@/lib/email/deliver";
import { sendAccountEmail, type MailResult } from "@/lib/email/send";
import { bookingLink, confirmationAllowed } from "@/lib/sms/confirmation";
import { wingmanNotifyTarget } from "@/lib/sms/config";

type BookingMailRow = {
  status: string;
  group_size: number;
  order_id: string | null;
  is_test_fixture: boolean;
  occasion: string | null;
  event_name: string | null;
  local_date: string | null;
  local_time_text: string | null;
  total_cents: number | null;
  night_pass_code: string | null;
  customer_email: string | null;
  host_name: string | null;
};

async function loadBookingMailRow(requestId: string): Promise<BookingMailRow | null> {
  const sql = getSql();
  const rows = (await sql`
    SELECT r.status, r.group_size, r.order_id, r.is_test_fixture, r.occasion,
           e.name AS event_name, e.local_date::text AS local_date, e.local_time_text,
           q.total_cents, b.night_pass_code, u.email AS customer_email,
           COALESCE(p.display_name, 'Wingman') AS host_name
    FROM booking_requests r
    LEFT JOIN events e ON e.id = r.event_id
    LEFT JOIN quotes q ON q.request_id = r.id AND q.status = 'accepted'
    LEFT JOIN bookings b ON b.request_id = r.id
    LEFT JOIN auth_users u ON u.id = r.customer_id
    LEFT JOIN wingmen w ON w.id = COALESCE(b.wingman_id, r.assigned_wingman_id)
    LEFT JOIN profiles p ON p.id = w.user_id
    WHERE r.id = ${requestId}::uuid
    LIMIT 1
  `) as BookingMailRow[];
  return rows[0] ?? null;
}

async function customerEmail(orderId: string | null, requestId: string | null) {
  const sql = getSql();
  const rows = (await sql`
    SELECT u.email, b.night_pass_code AS pass, o.total_cents
    FROM orders o
    LEFT JOIN auth_users u ON u.id = o.customer_id
    LEFT JOIN order_items i ON i.order_id = o.id
    LEFT JOIN bookings b ON b.request_id = i.request_id
    WHERE (${orderId}::uuid IS NOT NULL AND o.id = ${orderId}::uuid)
       OR (${requestId}::uuid IS NOT NULL AND i.request_id = ${requestId}::uuid)
    LIMIT 1
  `) as Array<{ email: string | null; pass: string | null; total_cents: number | null }>;
  return rows[0] ?? null;
}

/** Payment email — only after Stripe marks payment_status paid. Idempotent via dedupe_key. */
export async function notifyPaymentConfirmed(orderId: string | null, requestId: string | null): Promise<MailResult> {
  const row = await customerEmail(orderId, requestId);
  if (!row?.email) return { sent: false, reason: "provider_error" };
  const dedupe = `payment:${orderId ?? requestId}`;
  const sql = getSql();
  const prior = (await sql`
    SELECT id FROM email_deliveries
    WHERE dedupe_key = ${dedupe} AND status = 'accepted'
    LIMIT 1
  `) as Array<{ id: string }>;
  if (prior[0]) return { sent: true, messageId: "already_accepted" };
  const origin = publicOriginFromEnv();
  const loaded = requestId ? await loadBookingEmailDetails(requestId).catch(() => null) : null;
  const copy = paymentConfirmationCopy({
    pass: row.pass,
    link: `${origin}/bookings`,
    details: loaded?.details ?? null,
  });
  const result = await sendAccountEmail({
    to: row.email,
    subject: "Wingman payment received",
    text: copy.text,
    html: copy.html,
  });
  if (result.sent && result.messageId === "already_accepted") return result;
  await rememberDelivery({ kind: "payment_confirmed", dedupeKey: dedupe, to: row.email, result });
  return result;
}

export function mailNotice(result: MailResult | null | undefined): {
  sent: boolean;
  reason: "sent" | "duplicate" | "not_configured" | "not_sent";
} {
  if (!result) return { sent: false, reason: "not_sent" };
  if (result.sent && result.messageId === "already_accepted") return { sent: false, reason: "duplicate" };
  if (result.sent) return { sent: true, reason: "sent" };
  if (result.reason === "not_configured") return { sent: false, reason: "not_configured" };
  return { sent: false, reason: "not_sent" };
}

export async function notifyAssignment(requestId: string, hostName: string): Promise<MailResult> {
  const row = await customerEmail(null, requestId);
  if (!row?.email) return { sent: false, reason: "provider_error" };
  const dedupe = `assignment:${requestId}:${hostName}`;
  const sql = getSql();
  const prior = (await sql`
    SELECT id FROM email_deliveries
    WHERE dedupe_key = ${dedupe} AND status = 'accepted'
    LIMIT 1
  `) as Array<{ id: string }>;
  if (prior[0]) return { sent: true, messageId: "already_accepted" };
  const origin = publicOriginFromEnv();
  const copy = wingmanEmailParagraphs(
    "A Wingman is assigned",
    [`${hostName} is assigned to your booking. Assignment is separate from confirmation.`],
    `${origin}/bookings`,
  );
  const result = await sendAccountEmail({
    to: row.email,
    subject: "A Wingman is assigned",
    text: copy.text,
    html: copy.html,
  });
  await rememberDelivery({ kind: "wingman_assigned", dedupeKey: dedupe, to: row.email, result });
  return result;
}

function wingmanEmailParagraphs(title: string, paragraphs: string[], link: string) {
  return wingmanEmailLayout({
    preheader: title,
    title,
    paragraphs,
    cta: { label: "Open bookings", url: link },
  });
}

export async function notifyExistingWingman(email: string, origin: string): Promise<MailResult> {
  const sql = getSql();
  const users = (await sql`
    SELECT u.id
    FROM auth_users u
    JOIN wingmen w ON w.user_id = u.id
    WHERE u.email = ${email}
    LIMIT 1
  `) as Array<{ id: string }>;
  if (!users[0]) return { sent: false, reason: "provider_error" };
  const copy = wingmanEmailParagraphs(
    "Continue your Wingman profile",
    [
      "Sign in with this existing account to edit your Wingman profile.",
      "This message does not create a new account and does not verify identity or screening.",
    ],
    `${origin}/auth?mode=signin&next=%2Fhost%2Fprofile`,
  );
  const result = await sendAccountEmail({
    to: email,
    subject: "Continue your Wingman profile",
    text: copy.text,
    html: copy.html,
  });
  await rememberDelivery({
    kind: "wingman_invite",
    dedupeKey: `invite:${users[0].id}:${new Date().toISOString().slice(0, 13)}`,
    to: email,
    result,
  });
  return result;
}

/** Customer + admin booking confirmation emails after status is confirmed. */
export async function notifyBookingConfirmed(requestId: string): Promise<void> {
  const row = await loadBookingMailRow(requestId);
  if (!row || row.is_test_fixture || !confirmationAllowed(row.status)) return;

  const reference = row.night_pass_code || `WM-${requestId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const experience = row.event_name || row.occasion || "Wingman";
  const whenMiami = [row.local_date, row.local_time_text].filter(Boolean).join(" ") || "Time on the booking";
  const amount = ((row.total_cents ?? 0) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const link = bookingLink(row.order_id, requestId);

  if (row.customer_email) {
    const sql = getSql();
    const prior = (await sql`
      SELECT id FROM email_deliveries
      WHERE dedupe_key = ${`booking-email:${requestId}`} AND status = 'accepted'
      LIMIT 1
    `) as Array<{ id: string }>;
    if (!prior[0]) {
      const copy = bookingConfirmationCopy({
        reference,
        experience,
        whenMiami,
        guestCount: Number(row.group_size) || 1,
        amountPaid: amount,
        link,
        hostName: row.host_name,
      });
      const mailed = await sendAccountEmail({
        to: row.customer_email,
        subject: "Your Wingman booking is confirmed",
        text: copy.text,
        html: copy.html,
      });
      try {
        await rememberDelivery({
          kind: "booking_confirmation",
          dedupeKey: `booking-email:${requestId}`,
          to: row.customer_email,
          result: mailed,
        });
      } catch (error) {
        console.error(`[booking-email] ${requestId} log failed: ${error instanceof Error ? error.message : "unknown"}`);
      }
    }
  }

  await notifyAdminBooking(requestId, {
    reference,
    experience,
    whenMiami,
    guestCount: Number(row.group_size) || 1,
    link,
  });
}

export async function notifyAdminBooking(
  requestId: string,
  details: {
    reference: string;
    experience: string;
    whenMiami: string;
    guestCount: number;
    link: string;
  },
): Promise<MailResult | null> {
  const notify = wingmanNotifyTarget();
  if (!notify || notify.channel !== "email") return null;
  const dedupe = `admin-booking:${requestId}`;
  const sql = getSql();
  const prior = (await sql`
    SELECT id FROM email_deliveries
    WHERE dedupe_key = ${dedupe} AND status = 'accepted'
    LIMIT 1
  `) as Array<{ id: string }>;
  if (prior[0]) return { sent: true, messageId: "already_accepted" };
  const copy = adminBookingNoticeCopy(details);
  const result = await sendAccountEmail({
    to: notify.to,
    subject: `Wingman booking confirmed · ${details.reference}`,
    text: copy.text,
    html: copy.html,
  });
  await rememberDelivery({ kind: "admin_booking_notice", dedupeKey: dedupe, to: notify.to, result });
  return result;
}

export async function notifyBookingCancelled(requestId: string): Promise<MailResult | null> {
  const row = await loadBookingMailRow(requestId);
  if (!row || row.is_test_fixture || !row.customer_email) return null;
  const reference = row.night_pass_code || `WM-${requestId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const experience = row.event_name || row.occasion || "Wingman";
  const link = bookingLink(row.order_id, requestId);
  const dedupe = `cancel-email:${requestId}`;
  const sql = getSql();
  const prior = (await sql`
    SELECT id FROM email_deliveries
    WHERE dedupe_key = ${dedupe} AND status = 'accepted'
    LIMIT 1
  `) as Array<{ id: string }>;
  if (prior[0]) return { sent: true, messageId: "already_accepted" };
  const copy = cancellationCopy({ reference, experience, link });
  const result = await sendAccountEmail({
    to: row.customer_email,
    subject: "Wingman booking cancelled",
    text: copy.text,
    html: copy.html,
  });
  await rememberDelivery({ kind: "booking_cancelled", dedupeKey: dedupe, to: row.customer_email, result });
  return result;
}


type DetailRow = {
  customer_email: string | null;
  is_test_fixture: boolean;
  group_size: number | null;
  order_id: string | null;
  event_name: string | null;
  occasion: string | null;
  local_date: string | null;
  local_time_text: string | null;
  included_copy: string | null;
  venue_name: string | null;
  venue_address: string | null;
  total_cents: number | null;
  paid_cents: number | null;
  night_pass_code: string | null;
};

/** Everything a customer needs on the page: venue + address, venue-local date/time, guests, reference, inclusions, support. */
export async function loadBookingEmailDetails(
  requestId: string,
): Promise<{ email: string | null; fixture: boolean; link: string; details: BookingEmailDetails } | null> {
  const rows = (await getSql()`
    SELECT u.email AS customer_email, COALESCE(r.is_test_fixture, false) AS is_test_fixture,
           r.group_size, r.order_id, e.name AS event_name, r.occasion,
           e.local_date::text AS local_date, e.local_time_text, e.included_copy,
           v.name AS venue_name, v.address AS venue_address,
           q.total_cents, p.amount_cents AS paid_cents, b.night_pass_code
    FROM booking_requests r
    LEFT JOIN auth_users u ON u.id = r.customer_id
    LEFT JOIN events e ON e.id = r.event_id
    LEFT JOIN venues v ON v.id = e.venue_id
    LEFT JOIN bookings b ON b.request_id = r.id
    LEFT JOIN LATERAL (SELECT total_cents FROM quotes WHERE request_id = r.id AND status = 'accepted' ORDER BY created_at DESC LIMIT 1) q ON true
    LEFT JOIN LATERAL (SELECT amount_cents FROM payments WHERE request_id = r.id ORDER BY created_at DESC LIMIT 1) p ON true
    WHERE r.id = ${requestId}::uuid
    LIMIT 1
  `) as DetailRow[];
  const row = rows[0];
  if (!row) return null;
  const cents = row.paid_cents ?? row.total_cents;
  const origin = publicOriginFromEnv();
  return {
    email: row.customer_email,
    fixture: row.is_test_fixture,
    link: bookingLink(row.order_id, requestId),
    details: {
      reference: row.night_pass_code || `WM-${requestId.replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      experience: row.event_name || row.occasion || "Wingman",
      venueName: row.venue_name,
      venueAddress: row.venue_address,
      whenMiami: [row.local_date, row.local_time_text].filter(Boolean).join(" ") || null,
      guestCount: row.group_size == null ? null : Number(row.group_size),
      amountText:
        cents == null ? null : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }),
      inclusions: row.included_copy,
      supportUrl: `${origin}/profile/support`,
    },
  };
}

async function sendOnce(input: {
  kind: string;
  dedupeKey: string;
  to: string;
  subject: string;
  copy: { html: string; text: string };
}): Promise<MailResult> {
  const sql = getSql();
  const prior = (await sql`
    SELECT id FROM email_deliveries WHERE dedupe_key = ${input.dedupeKey} AND status = 'accepted' LIMIT 1
  `) as Array<{ id: string }>;
  if (prior[0]) return { sent: true, messageId: "already_accepted" };
  const result = await sendAccountEmail({ to: input.to, subject: input.subject, text: input.copy.text, html: input.copy.html });
  await rememberDelivery({ kind: input.kind, dedupeKey: input.dedupeKey, to: input.to, result });
  return result;
}

/** Operator marked the venue Confirmed or Declined. Idempotent per booking + status; failed sends can be retried. */
export async function notifyVenueStatus(requestId: string, kind: "confirmed" | "declined"): Promise<MailResult | null> {
  const loaded = await loadBookingEmailDetails(requestId);
  if (!loaded || loaded.fixture || !loaded.email) return null;
  const copy = venueStatusCopy({ kind, details: loaded.details, link: loaded.link });
  return sendOnce({
    kind: `venue_${kind}`,
    dedupeKey: `venue-${kind}:${requestId}`,
    to: loaded.email,
    subject: kind === "confirmed" ? "Your Wingman reservation is confirmed" : "Update on your Wingman reservation",
    copy,
  });
}

/** Sent only after Stripe reports the refund `succeeded`. One mail per Stripe refund id. */
export async function notifyRefund(
  requestId: string,
  input: { amountCents: number; full: boolean; stripeRefundId?: string },
): Promise<MailResult | null> {
  const loaded = await loadBookingEmailDetails(requestId);
  if (!loaded || !loaded.email) return null;
  const refundText = (input.amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const copy = refundCopy({ details: loaded.details, refundText, full: input.full, link: loaded.link });
  return sendOnce({
    kind: "refund_issued",
    dedupeKey: `refund:${requestId}:${input.stripeRefundId ?? input.amountCents}`,
    to: loaded.email,
    subject: input.full ? "Your Wingman refund has been issued" : "A partial Wingman refund has been issued",
    copy,
  });
}
