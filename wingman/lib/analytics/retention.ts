import { getSql } from "@/lib/neon";
import { runQuietly } from "@/lib/analytics/schedule";

export const RETENTION_COPY = {
  upcoming_reminder: "Your booking is coming up. Open Bookings for the time and meeting place.",
  post_booking_followup: "Your booking time has passed. Open the booking if you need the receipt or support.",
  feedback_request: "If the night happened, you can leave genuine feedback on the booking. Skip this if you would rather not.",
  rebooking_cta: "When you want another night, open Discover. This is optional.",
} as const;

export type RetentionKind = keyof typeof RETENTION_COPY;

export function queueRetention(bookingId: string): void {
  runQuietly(() => insertRetention(bookingId));
}

export function cancelRetention(bookingId: string): void {
  runQuietly(async () => {
    await getSql()`
      UPDATE retention_messages
      SET status = 'cancelled'
      WHERE booking_id = ${bookingId} AND status = 'queued'
    `;
  });
}

async function insertRetention(bookingId: string): Promise<void> {
  const rows = (await getSql()`
    SELECT customer_id, starts_at
    FROM booking_requests
    WHERE id = ${bookingId}::uuid
    LIMIT 1
  `) as Array<{ customer_id: string | null; starts_at: Date | string | null }>;
  const row = rows[0];
  if (!row) return;
  const start = row.starts_at instanceof Date ? row.starts_at : new Date(String(row.starts_at ?? ""));
  const base = Number.isNaN(start.getTime()) ? new Date() : start;
  const messages: Array<{ kind: RetentionKind; sendAfter: string }> = [
    { kind: "upcoming_reminder", sendAfter: shift(base, -24) },
    { kind: "post_booking_followup", sendAfter: shift(base, 12) },
    { kind: "feedback_request", sendAfter: shift(base, 36) },
    { kind: "rebooking_cta", sendAfter: shift(base, 72) },
  ];
  for (const message of messages) {
    await getSql()`
      INSERT INTO retention_messages (booking_id, user_id, kind, body, send_after)
      VALUES (
        ${bookingId},
        ${row.customer_id},
        ${message.kind},
        ${RETENTION_COPY[message.kind]},
        ${message.sendAfter}::timestamptz
      )
      ON CONFLICT (booking_id, kind) DO NOTHING
    `;
  }
}

function shift(base: Date, hours: number): string {
  return new Date(base.getTime() + hours * 60 * 60 * 1000).toISOString();
}
