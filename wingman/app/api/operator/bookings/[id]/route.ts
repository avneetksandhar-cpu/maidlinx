import { NextResponse } from "next/server";
import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";
import { AdminBookingError, editAdminBooking } from "@/lib/bookings/admin-service";
import { isUuid } from "@/lib/bookings/admin";
import { getSql } from "@/lib/neon";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  if (!isUuid(id)) return jsonError("Booking not found.", 404);

  const rows = (await getSql()`
    SELECT r.id, r.status, r.starts_at, r.created_at, r.group_size, r.customer_id,
           r.drink_option, r.booking_kind, r.area, r.occasion, r.special_requests,
           r.night_plan, r.offer_id, r.event_id, r.assigned_wingman_id, r.arrived_at,
           e.venue_id,
           cu.email AS customer_email,
           p.display_name AS customer_name,
           p.phone AS customer_phone,
           COALESCE(w.display_name, '') AS wingman_name,
           COALESCE(e.name, r.occasion) AS event_name,
           v.name AS venue_name,
           CASE
             WHEN e.image_url IS NOT NULL AND btrim(e.image_url) <> '' AND e.image_url !~* '^data:' THEN e.image_url
             WHEN v.hero_photo_url IS NOT NULL AND btrim(v.hero_photo_url) <> '' AND v.hero_photo_url !~* '^data:' THEN v.hero_photo_url
             ELSE ''
           END AS photo_url,
           q.subtotal_cents, q.customer_fee_cents, q.total_cents, q.status AS quote_status,
           pay.id AS payment_id, pay.status AS payment_status, pay.amount_cents, pay.currency,
           pay.stripe_payment_intent_id,
           pay.stripe_checkout_session_id, pay.refunded_cents,
           w.user_id AS wingman_user_id,
           (wp.photo_url IS NOT NULL AND btrim(wp.photo_url) <> '') AS wingman_has_photo,
           substring(wp.photo_url from ';seq=([0-9]{10,16});') AS wingman_photo_seq,
           wp.updated_at AS wingman_updated_at,
           s.status AS slot_status,
           b.night_pass_code AS pass_code,
           COALESCE(i.identity_status, 'not_started') AS identity_status,
           COALESCE(i.age_verified, false) AS age_verified,
           (p.photo_url IS NOT NULL AND btrim(p.photo_url) <> '') AS customer_has_photo,
           substring(p.photo_url from ';seq=([0-9]{10,16});') AS customer_photo_seq,
           p.updated_at AS customer_updated_at,
           EXISTS (
             SELECT 1 FROM booking_admin_actions a
             WHERE a.request_id = r.id AND a.action = 'payment_received_outside'
           ) AS payment_received_outside
    FROM booking_requests r
    JOIN auth_users cu ON cu.id = r.customer_id
    LEFT JOIN profiles p ON p.id = r.customer_id
    LEFT JOIN wingmen w ON w.id = r.assigned_wingman_id
    LEFT JOIN events e ON e.id = r.event_id
    LEFT JOIN venues v ON v.id = e.venue_id
    LEFT JOIN quotes q ON q.request_id = r.id
    LEFT JOIN profiles wp ON wp.id = w.user_id
    LEFT JOIN LATERAL (
      SELECT id, status, amount_cents, currency, stripe_payment_intent_id, stripe_checkout_session_id, refunded_cents
      FROM payments
      WHERE request_id = r.id
      ORDER BY CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN 0 ELSE 1 END, created_at DESC
      LIMIT 1
    ) pay ON true
    LEFT JOIN booking_slots s ON s.request_id = r.id
    LEFT JOIN bookings b ON b.request_id = r.id
    LEFT JOIN identity_verifications i ON i.user_id = r.customer_id AND i.user_type = 'customer'
    WHERE r.id = ${id}::uuid
    LIMIT 1
  `) as Array<Record<string, unknown>>;
  const row = rows[0];
  if (!row) return jsonError("Booking not found.", 404);
  const customerId = row.customer_id ? String(row.customer_id) : "";
  const customerPhotoUrl =
    row.customer_has_photo === true && customerId
      ? staffProfilePhotoUrl(
          customerId,
          profilePhotoVersion({
            seq: row.customer_photo_seq ? String(row.customer_photo_seq) : null,
            updatedAt: row.customer_updated_at instanceof Date || typeof row.customer_updated_at === "string" ? row.customer_updated_at : null,
          }),
        )
      : null;
  delete row.customer_has_photo;
  delete row.customer_photo_seq;
  delete row.customer_updated_at;
  row.customer_photo_url = customerPhotoUrl;
  const wingmanProfileId = row.wingman_user_id ? String(row.wingman_user_id) : "";
  row.wingman_photo_url =
    row.wingman_has_photo === true && wingmanProfileId
      ? staffProfilePhotoUrl(
          wingmanProfileId,
          profilePhotoVersion({
            seq: row.wingman_photo_seq ? String(row.wingman_photo_seq) : null,
            updatedAt: row.wingman_updated_at instanceof Date || typeof row.wingman_updated_at === "string" ? row.wingman_updated_at : null,
          }),
        )
      : null;
  row.wingman_profile_id = wingmanProfileId || null;
  delete row.wingman_has_photo;
  delete row.wingman_photo_seq;
  delete row.wingman_updated_at;
  delete row.wingman_user_id;

  const actions = (await getSql()`
    SELECT a.action, a.reason, a.created_at, u.email AS admin_email
    FROM booking_admin_actions a
    LEFT JOIN auth_users u ON u.id = a.admin_user_id
    WHERE a.request_id = ${id}::uuid
    ORDER BY a.created_at DESC
    LIMIT 25
  `) as Array<Record<string, unknown>>;
  let audit: Array<Record<string, unknown>> = [];
  try {
    audit = (await getSql()`
      SELECT a.action, a.from_state, a.to_state, a.created_at, pr.display_name AS actor
      FROM audit_events a
      LEFT JOIN profiles pr ON pr.id = a.actor_id
      WHERE a.entity_id = ${id}
        AND a.entity_type IN ('booking_request', 'booking')
      ORDER BY a.created_at DESC
      LIMIT 25
    `) as Array<Record<string, unknown>>;
  } catch {
    audit = [];
  }
  const support = (await getSql()`
    SELECT count(*)::int AS n FROM support_cases WHERE request_id = ${id}::uuid
  `) as Array<{ n: number }>;
  return NextResponse.json({ booking: row, actions, audit, supportCount: Number(support[0]?.n ?? 0) });
}

/**
 * Edit a booking: time, party size, Wingman, internal notes, limited status, customer contact.
 * Never alters payments.amount_cents. Paid bookings need an explicit paid-change reason.
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  if (!isUuid(id)) return jsonError("Booking not found.", 404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request.", 400);
  }
  try {
    const result = await editAdminBooking(user, id, body);
    let notified = false;
    let notification: "sent" | "duplicate" | "not_configured" | "not_sent" | null = null;
    if (result.wingmanChanged && result.hostName) {
      try {
        const { mailNotice, notifyAssignment } = await import("@/lib/email/booking-mail");
        const mail = await notifyAssignment(id, result.hostName);
        const notice = mailNotice(mail);
        notified = notice.sent;
        notification = notice.reason;
      } catch (error) {
        console.error(`[operator-edit-assign-mail] ${id} failed: ${error instanceof Error ? error.message : "unknown"}`);
        notification = "not_sent";
      }
    }
    if (result.meetingChanged) {
      try {
        const { notifyBooking } = await import("@/lib/notifications/ops-notify");
        const { createHash } = await import("node:crypto");
        const stamp = createHash("sha256")
          .update(result.meetingInstructions ?? "cleared")
          .digest("hex")
          .slice(0, 12);
        const delivered = await notifyBooking(id, "meeting_instructions", {
          notes: result.meetingInstructions ?? "Meeting instructions on your booking were cleared. Open the booking for the saved details.",
          discriminator: stamp,
        });
        const email = delivered[0];
        if (!email) notification = "not_sent";
        else if (email.status === "sent") notification = "sent";
        else if (email.duplicate) notification = "duplicate";
        else if (email.error === "not_configured") notification = "not_configured";
        else notification = "not_sent";
        notified = notification === "sent";
      } catch (error) {
        console.error(`[operator-meeting-mail] ${id} failed: ${error instanceof Error ? error.message : "unknown"}`);
        notification = "not_sent";
      }
    }
    return NextResponse.json({ ...result, notified, notification });
  } catch (error) {
    if (error instanceof AdminBookingError) return jsonError(error.message, error.status);
    console.error(`[operator-edit-booking] ${id} failed: ${error instanceof Error ? error.message : "unknown"}`);
    return jsonError("That edit could not be saved.", 500);
  }
}
