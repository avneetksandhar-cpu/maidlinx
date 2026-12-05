import { notifyAdminBooking } from "@/lib/email/booking-mail";
import { rememberDelivery } from "@/lib/email/deliver";
import { sendAccountEmail } from "@/lib/email/send";
import { bookingConfirmationCopy } from "@/lib/email/templates";
import { getSql } from "@/lib/neon";
import { bookingLink, confirmationAllowed, customerConfirmationText, wingmanNoticeText } from "@/lib/sms/confirmation";
import { smsProviderConfigured, wingmanNotifyTarget } from "@/lib/sms/config";
import { sendTransactionalSms } from "@/lib/sms/send";

type NoticeRow = {
  id: string;
  status: string;
  attempts: number;
};

/** One text per booking. A later webhook retries a failed text and does not create another booking. */
export async function deliverBookingNotices(requestId: string): Promise<void> {
  const sql = getSql();
  const rows = (await sql`
    SELECT r.status, r.group_size, r.customer_sms_e164, r.sms_consent_at, r.order_id,
           r.is_test_fixture, r.occasion, e.name AS event_name, e.local_date::text AS local_date,
           e.local_time_text, q.total_cents, b.night_pass_code, u.email AS customer_email,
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
  `) as Array<{
    status: string;
    group_size: number;
    customer_sms_e164: string | null;
    sms_consent_at: string | null;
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
  }>;
  const row = rows[0];
  if (!row || row.is_test_fixture || !confirmationAllowed(row.status)) return;

  const reference = row.night_pass_code || `WM-${requestId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const experience = row.event_name || row.occasion || "Wingman";
  const whenMiami = [row.local_date, row.local_time_text].filter(Boolean).join(" ") || "Time on the booking";
  const amount = ((row.total_cents ?? 0) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const link = bookingLink(row.order_id, requestId);
  const customerBody = customerConfirmationText({
    reference,
    experience,
    whenMiami,
    guestCount: Number(row.group_size) || 1,
    amountPaid: amount,
    link,
  });

  if (row.customer_email) {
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

  if (row.sms_consent_at && row.customer_sms_e164) {
    await sendOnce({
      requestId,
      kind: "customer_confirmation",
      to: row.customer_sms_e164,
      body: customerBody,
      channel: "sms",
    });
  } else {
    await skipOnce(requestId, "customer_confirmation", "no_consent");
  }

  const notify = wingmanNotifyTarget();
  if (!notify) {
    await skipOnce(requestId, "wingman_notice", "not_configured");
    try {
      await sql`
        INSERT INTO admin_alerts (kind, message)
        SELECT 'wingman_notice', ${`Anderson was not notified for booking ${requestId}. Set WINGMAN_NOTIFY_CHANNEL and WINGMAN_NOTIFY_TO.`}
        WHERE NOT EXISTS (
          SELECT 1 FROM admin_alerts WHERE kind = 'wingman_notice' AND message LIKE ${"%" + requestId + "%"}
        )
      `;
    } catch {
      // The skipped sms_messages row is the delivery record if the alert table rejects the write.
    }
    return;
  }
  await sendOnce({
    requestId,
    kind: "wingman_notice",
    to: notify.to,
    body: wingmanNoticeText({
      reference,
      experience,
      whenMiami,
      guestCount: Number(row.group_size) || 1,
      link,
    }),
    channel: notify.channel,
  });
}

async function skipOnce(requestId: string, kind: string, error: string) {
  const sql = getSql();
  await sql`
    INSERT INTO sms_messages (request_id, kind, body, status, error)
    VALUES (${requestId}::uuid, ${kind}, ${""}, 'skipped', ${error})
    ON CONFLICT (request_id, kind) DO NOTHING
  `;
}

async function sendOnce(input: {
  requestId: string;
  kind: string;
  to: string;
  body: string;
  channel: "sms" | "email";
}) {
  const sql = getSql();
  await sql`
    INSERT INTO sms_messages (request_id, kind, to_e164, body, status)
    VALUES (${input.requestId}::uuid, ${input.kind}, ${input.to}, ${input.body}, 'queued')
    ON CONFLICT (request_id, kind) DO NOTHING
  `;
  const existing = (await sql`
    SELECT id, status, attempts
    FROM sms_messages
    WHERE request_id = ${input.requestId}::uuid AND kind = ${input.kind}
    LIMIT 1
  `) as NoticeRow[];
  const notice = existing[0];
  if (!notice || notice.status === "sent" || notice.status === "skipped") return;
  if (input.channel === "sms" && !smsProviderConfigured()) {
    await sql`
      UPDATE sms_messages
      SET status = 'failed', error = 'not_configured', attempts = attempts + 1
      WHERE id = ${notice.id}::uuid AND status <> 'sent'
    `;
    return;
  }
  const result =
    input.channel === "email"
      ? await sendAccountEmail({ to: input.to, subject: "Wingman booking confirmed", text: input.body }).then((mail) =>
          mail.sent
            ? { sent: true as const, providerId: mail.messageId }
            : { sent: false as const, reason: mail.reason, detail: mail.reason },
        )
      : await sendTransactionalSms({ to: input.to, body: input.body });
  if (result.sent) {
    await sql`
      UPDATE sms_messages
      SET status = 'sent', provider_id = ${result.providerId}, error = NULL, sent_at = now(), attempts = attempts + 1
      WHERE id = ${notice.id}::uuid AND status <> 'sent'
    `;
    return;
  }
  await sql`
    UPDATE sms_messages
    SET status = 'failed', error = ${result.detail ?? result.reason}, attempts = attempts + 1
    WHERE id = ${notice.id}::uuid AND status <> 'sent'
  `;
}
