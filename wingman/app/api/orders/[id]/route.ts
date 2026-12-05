import { NextResponse } from "next/server";
import { isResponse, jsonError, requireSession } from "@/lib/api/http";
import { approvedEventImage, approvedVenuePhoto } from "@/lib/account/queries";
import { readPurchasedTerms } from "@/lib/bookings/purchased-terms";
import { withUserContext } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireSession();
  if (isResponse(user)) return user;
  const { id } = await context.params;

  try {
    const data = await withUserContext(user, async (client) => {
      const order = await client.query(
        `SELECT * FROM orders WHERE id = $1 AND (customer_id = $2 OR $3 IN ('admin', 'owner'))`,
        [id, user.id, user.role],
      );
      if (!order.rows[0]) return null;
      const items = await client.query(
        `SELECT i.*, r.status AS request_status, r.assigned_wingman_id, r.drink_option,
                r.starts_at AS booking_starts_at, r.area, r.booking_kind,
                b.night_pass_code, b.status AS booking_status,
                p.display_name AS wingman_name,
                (r.status IS DISTINCT FROM 'confirmed' AND r.status IS DISTINCT FROM 'in_progress' AND r.status IS DISTINCT FROM 'completed') AS confirmation_pending
         FROM order_items i
         LEFT JOIN booking_requests r ON r.id = i.request_id
         LEFT JOIN bookings b ON b.request_id = r.id
         LEFT JOIN wingmen w ON w.id = COALESCE(b.wingman_id, r.assigned_wingman_id)
         LEFT JOIN profiles p ON p.id = w.user_id
         WHERE i.order_id = $1
         ORDER BY i.created_at`,
        [id],
      );
      const confirmation = await client.query<{
        request_id: string | null;
        experience_name: string | null;
        venue_name: string | null;
        guest_count: number | null;
        unit_price_cents: number | null;
        starts_at: string | null;
        request_status: string | null;
        night_plan: unknown;
        group_size: number | null;
        night_pass_code: string | null;
        event_name: string | null;
        event_image_url: string | null;
        event_image_verified: boolean | null;
        event_image_review_required: boolean | null;
        venue_hero_photo: string | null;
        venue_image_review_required: boolean | null;
        venue_address: string | null;
        payment_status: string | null;
        amount_cents: number | null;
        currency: string | null;
        order_status: string;
      }>(
        `SELECT i.request_id, i.experience_name, i.venue_name, i.guest_count, i.unit_price_cents,
                r.starts_at, r.status AS request_status, r.night_plan, r.group_size,
                b.night_pass_code, e.name AS event_name,
                e.image_url AS event_image_url,
                COALESCE(e.image_usage_verified, false) AS event_image_verified,
                COALESCE(e.image_review_required, false) AS event_image_review_required,
                v.hero_photo_url AS venue_hero_photo,
                COALESCE(v.image_review_required, false) AS venue_image_review_required,
                v.address AS venue_address,
                p.status AS payment_status, p.amount_cents, p.currency,
                o.status AS order_status
         FROM orders o
         JOIN order_items i ON i.order_id = o.id
         LEFT JOIN booking_requests r ON r.id = i.request_id
         LEFT JOIN bookings b ON b.request_id = r.id
         LEFT JOIN events e ON e.id = COALESCE(r.event_id, i.event_id)
         LEFT JOIN venues v ON v.id = e.venue_id
         LEFT JOIN LATERAL (
           SELECT status, amount_cents, currency
           FROM payments
           WHERE order_id = o.id OR request_id = i.request_id
           ORDER BY CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN 0 ELSE 1 END, created_at DESC
           LIMIT 1
         ) p ON true
         WHERE o.id = $1
         ORDER BY i.created_at`,
        [id],
      );
      return {
        order: order.rows[0],
        items: items.rows,
        confirmation: confirmation.rows.map((row) => {
          const purchased = readPurchasedTerms(row.night_plan);
          const photo =
            approvedEventImage({
              eventImageUrl: row.event_image_url,
              eventImageVerified: Boolean(row.event_image_verified),
              eventImageReviewRequired: Boolean(row.event_image_review_required),
            }) ||
            approvedVenuePhoto({
              venueHeroPhoto: row.venue_hero_photo,
              venueImageReviewRequired: Boolean(row.venue_image_review_required),
            });
          const verified = row.payment_status === "paid" || row.payment_status === "partially_refunded" || row.payment_status === "refunded";
          const amount = row.amount_cents ?? purchased?.amountCents ?? row.unit_price_cents;
          return {
            requestId: row.request_id,
            title: row.event_name || purchased?.experienceName || row.experience_name || "Wingman",
            venueName: row.venue_name || purchased?.venueName || null,
            photoUrl: photo,
            startsAt: row.starts_at,
            guestCount: row.group_size ?? purchased?.guestCount ?? row.guest_count,
            amountCents: amount == null ? null : Number(amount),
            currency: (row.currency || purchased?.currency || "usd").toLowerCase(),
            reference: row.night_pass_code,
            paymentStatus: row.payment_status,
            requestStatus: row.request_status,
            verified,
            pending: !verified && row.payment_status !== "failed" && row.order_status !== "payment_failed",
          };
        }),
      };
    });
    if (!data) return jsonError("Order not found.", 404);
    return NextResponse.json(data);
  } catch {
    return jsonError("Order is unavailable right now.", 503);
  }
}
