import { isResponse, jsonError, requireSession } from "@/lib/api/http";
import { canReadBooking } from "@/lib/bookings/guard";
import { withUserContext } from "@/lib/db";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireSession();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  const row = await withUserContext(user, async (client) => {
    const result = await client.query<{
      id: string;
      customer_id: string;
      status: string;
      group_size: number;
      starts_at: string;
      occasion: string;
      area: string;
      event_name: string | null;
      venue_name: string | null;
      local_date: string | null;
      local_time_text: string | null;
      wingman_name: string | null;
      pass_code: string | null;
      total_cents: number | null;
      slot_status: string | null;
      payment_status: string | null;
    }>(
      `SELECT r.id, r.customer_id, r.status, r.group_size, r.starts_at, r.occasion, r.area,
              e.name AS event_name, v.name AS venue_name, e.local_date::text AS local_date, e.local_time_text,
              w.display_name AS wingman_name, q.total_cents, s.status AS slot_status, p.status AS payment_status,
              b.night_pass_code AS pass_code
       FROM booking_requests r
       LEFT JOIN events e ON e.id = r.event_id
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN wingmen w ON w.id = COALESCE(r.assigned_wingman_id, r.requested_wingman_id)
       LEFT JOIN quotes q ON q.request_id = r.id
       LEFT JOIN booking_slots s ON s.request_id = r.id
       LEFT JOIN payments p ON p.request_id = r.id
       LEFT JOIN bookings b ON b.request_id = r.id
       WHERE r.id = $1
       LIMIT 1`,
      [id],
    );
    return result.rows[0] ?? null;
  });
  if (!row || !canReadBooking(user, row.customer_id)) return jsonError("Booking not found.", 404);
  const paid =
    row.status === "paid" ||
    row.status === "confirmed" ||
    row.status === "awaiting_wingman_assignment" ||
    row.status === "wingman_assigned" ||
    row.payment_status === "paid";
  const first = String(row.wingman_name ?? "").split(" ")[0];
  return NextResponse.json({
    booking: {
      id: row.id,
      reference: row.id.replace(/-/g, "").slice(0, 8).toUpperCase(),
      passCode: row.pass_code,
      status: row.status,
      slotStatus: row.slot_status,
      paymentStatus: row.payment_status,
      paid,
      partySize: row.group_size,
      startsAt: row.starts_at,
      date: row.local_date,
      time: row.local_time_text,
      eventName: row.event_name || row.occasion,
      venueName: row.venue_name,
      area: row.area,
      wingmanFirstName: first || null,
      totalCents: paid ? row.total_cents : null,
      quotedCents: row.total_cents,
    },
  });
}
