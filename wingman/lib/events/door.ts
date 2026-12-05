import type { PoolClient } from "pg";
import type { AuthUser } from "@/lib/auth/types";
import { withUserContext } from "@/lib/db";
import { instantKey, miamiSlotLabel } from "@/lib/events/availability";
import { occupiedSeatsSql } from "@/lib/catalog/party-size";
import { doorOccupiedSeats } from "@/lib/events/door-roster";
import {
  BOOKING_ALERT_WINDOW_DAYS,
  confirmedPaidStatuses,
  inactiveSeatStatuses,
  doorArrivalSummary,
  isCancelledDoorStatus,
  paymentModeFromStripeIds,
  type BookingAlert,
  type DoorArrivalSummary,
  type PaymentMode,
  uniqueBookingAlerts,
} from "@/lib/events/phone-desk";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";

const UUID = /^[0-9a-f-]{36}$/i;

type AlertRow = {
  payment_id: string;
  request_id: string;
  event_id: string;
  guests: number;
  session_id: string | null;
  intent_id: string | null;
  confirmed_at: Date | string;
};

/**
 * Paid bookings confirmed in the recent window, one row per payment.
 * Webhook retries update the same payment, so they cannot add a second alert.
 */
export async function loadBookingAlerts(client: PoolClient): Promise<BookingAlert[]> {
  const result = await client.query<AlertRow>(
    `SELECT DISTINCT ON (p.id)
        p.id::text AS payment_id,
        r.id::text AS request_id,
        r.event_id::text AS event_id,
        COALESCE(r.group_size, 0)::int AS guests,
        p.stripe_checkout_session_id AS session_id,
        p.stripe_payment_intent_id AS intent_id,
        COALESCE(b.confirmed_at, p.updated_at) AS confirmed_at
     FROM payments p
     JOIN booking_requests r ON r.id = p.request_id
     LEFT JOIN bookings b ON b.request_id = r.id
     WHERE p.status = 'paid'
       AND r.event_id IS NOT NULL
       AND r.status::text = ANY($1::text[])
       AND COALESCE(b.confirmed_at, p.updated_at) >= now() - ($2::int * interval '1 day')
     ORDER BY p.id, COALESCE(b.confirmed_at, p.updated_at) DESC`,
    [confirmedPaidStatuses(), BOOKING_ALERT_WINDOW_DAYS],
  );
  return uniqueBookingAlerts(
    result.rows.map((row) => ({
      paymentId: row.payment_id,
      requestId: row.request_id,
      eventId: row.event_id,
      guests: Number(row.guests ?? 0),
      mode: paymentModeFromStripeIds(row.session_id, row.intent_id),
      confirmedAt: row.confirmed_at instanceof Date ? row.confirmed_at.toISOString() : String(row.confirmed_at),
    })),
  );
}

export type DoorBooking = {
  id: string;
  guestName: string;
  /** Customer profile id. Photos are resolved from this, never from guestName. */
  profileId: string | null;
  photoUrl: string | null;
  partySize: number;
  cancelled: boolean;
  statusLabel: string;
  paymentMode: PaymentMode;
  when: string;
  arrivedAt: string | null;
  idShownAt: string | null;
  passCode: string | null;
  /** True only when this profile's identity record says the guest is 21+. */
  ageVerified: boolean;
  /** Assigned host's public name. Empty until a Wingman is assigned. */
  assignedWingmanName: string | null;
};

export type DoorList = {
  eventName: string;
  venueName: string;
  bookings: DoorBooking[];
  guestTotal: number;
  bookingCount: number;
  arrival: DoorArrivalSummary;
};

function stamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

export async function listEventDoor(user: AuthUser, eventId: string): Promise<DoorList> {
  if (!UUID.test(eventId)) throw new Error("Event not found.");
  return withUserContext(user, async (client) => {
    const found = await client.query<{ experience_category: string | null; event_name: string; venue_name: string }>(
      `SELECT e.experience_category, e.name AS event_name, COALESCE(v.name, '') AS venue_name
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.id = $1::uuid`,
      [eventId],
    );
    if (!found.rows[0]) throw new Error("Event not found.");
    const category = found.rows[0].experience_category;
    const result = await client.query<{
      request_id: string;
      guest_name: string;
      party_size: number;
      request_status: string;
      starts_at: Date | string | null;
      session_id: string | null;
      intent_id: string | null;
      arrived_at: Date | string | null;
      id_shown_at: Date | string | null;
      profile_id: string | null;
      has_photo: boolean | null;
      photo_seq: string | null;
      profile_updated_at: Date | string | null;
      pass_code: string | null;
      age_verified: boolean | null;
      assigned_wingman_name: string | null;
    }>(
      `SELECT
          r.id::text AS request_id,
          r.customer_id::text AS profile_id,
          COALESCE(NULLIF(btrim(pr.display_name), ''), NULLIF(btrim(cu.email), ''), 'Guest') AS guest_name,
          (pr.photo_url IS NOT NULL AND btrim(pr.photo_url) <> '') AS has_photo,
          substring(pr.photo_url from ';seq=([0-9]{10,16});') AS photo_seq,
          pr.updated_at AS profile_updated_at,
          COALESCE(r.group_size, 0)::int AS party_size,
          r.status::text AS request_status,
          r.starts_at,
          r.arrived_at,
          r.id_shown_at,
          b.night_pass_code AS pass_code,
          p.stripe_checkout_session_id AS session_id,
          p.stripe_payment_intent_id AS intent_id,
          COALESCE((
            SELECT iv.age_verified
            FROM identity_verifications iv
            WHERE iv.user_id = r.customer_id AND iv.user_type = 'customer'
            LIMIT 1
          ), false) AS age_verified,
          NULLIF(btrim(aw.display_name), '') AS assigned_wingman_name
       FROM booking_requests r
       LEFT JOIN auth_users cu ON cu.id = r.customer_id
       LEFT JOIN profiles pr ON pr.id = r.customer_id
       LEFT JOIN wingmen aw ON aw.id = r.assigned_wingman_id
       LEFT JOIN bookings b ON b.request_id = r.id
       LEFT JOIN LATERAL (
         SELECT stripe_checkout_session_id, stripe_payment_intent_id
         FROM payments
         WHERE request_id = r.id
         ORDER BY CASE WHEN status = 'paid' THEN 0 ELSE 1 END, updated_at DESC
         LIMIT 1
       ) p ON true
       WHERE r.event_id = $1::uuid
         AND r.status::text <> 'draft'
       ORDER BY r.starts_at ASC NULLS LAST, r.created_at ASC`,
      [eventId],
    );
    const bookings: DoorBooking[] = result.rows.map((row) => {
      const cancelled = isCancelledDoorStatus(row.request_status);
      const starts = row.starts_at instanceof Date ? row.starts_at.toISOString() : row.starts_at ? String(row.starts_at) : "";
      const profileId = row.profile_id || null;
      const photoUrl =
        row.has_photo === true && profileId
          ? staffProfilePhotoUrl(
              profileId,
              profilePhotoVersion({ seq: row.photo_seq, updatedAt: row.profile_updated_at }),
            )
          : null;
      return {
        id: row.request_id,
        guestName: row.guest_name || "Guest",
        profileId,
        photoUrl,
        partySize: doorOccupiedSeats(category, Number(row.party_size ?? 0)),
        cancelled,
        statusLabel: row.request_status === "refunded" ? "Refunded" : cancelled ? "Cancelled" : "Booked",
        paymentMode: paymentModeFromStripeIds(row.session_id, row.intent_id),
        when: miamiSlotLabel(starts),
        arrivedAt: stamp(row.arrived_at),
        idShownAt: stamp(row.id_shown_at),
        passCode: row.pass_code ? String(row.pass_code) : null,
        ageVerified: row.age_verified === true,
        assignedWingmanName: row.assigned_wingman_name ? String(row.assigned_wingman_name) : null,
      };
    });
    const guestTotal = bookings.reduce((sum, booking) => (booking.cancelled ? sum : sum + booking.partySize), 0);
    return {
      eventName: found.rows[0].event_name || "Event",
      venueName: found.rows[0].venue_name || "",
      bookings,
      guestTotal,
      bookingCount: bookings.length,
      arrival: doorArrivalSummary(bookings),
    };
  });
}

export type DoorCheckField = "arrived" | "id_shown";

/**
 * Staff check-in. Writes only arrived_at or id_shown_at.
 * Cancelled and refunded rows are rejected. Payment, price, and seat columns stay as they are.
 */
export async function setEventDoorCheckIn(
  user: AuthUser,
  input: { eventId: string; requestId: string; field: DoorCheckField; mark: boolean },
): Promise<void> {
  if (!UUID.test(input.eventId) || !UUID.test(input.requestId)) throw new Error("Booking not found.");
  if (input.field !== "arrived" && input.field !== "id_shown") throw new Error("Choose arrived or ID shown.");
  await withUserContext(user, async (client) => {
    const current = await client.query<{ status: string }>(
      `SELECT status::text AS status
       FROM booking_requests
       WHERE id = $1::uuid AND event_id = $2::uuid`,
      [input.requestId, input.eventId],
    );
    const row = current.rows[0];
    if (!row) throw new Error("Booking not found.");
    if (isCancelledDoorStatus(row.status)) {
      throw new Error("Cancelled or refunded bookings cannot be checked in.");
    }
    const sql =
      input.field === "arrived"
        ? `UPDATE booking_requests
           SET arrived_at = CASE WHEN $3::boolean THEN now() ELSE NULL END
           WHERE id = $1::uuid
             AND event_id = $2::uuid
             AND status::text <> 'cancelled'
             AND status::text <> 'refunded'
             AND app_is_operator()`
        : `UPDATE booking_requests
           SET id_shown_at = CASE WHEN $3::boolean THEN now() ELSE NULL END
           WHERE id = $1::uuid
             AND event_id = $2::uuid
             AND status::text <> 'cancelled'
             AND status::text <> 'refunded'
             AND app_is_operator()`;
    const updated = await client.query(sql, [input.requestId, input.eventId, input.mark]);
    if (updated.rowCount !== 1) throw new Error("Check-in could not be saved.");
  });
}

/** Guest count per slot for the phone desk. Cancelled and draft requests are not occupancy. */
export async function slotGuestCountsForEvents(
  user: AuthUser,
  eventIds: string[],
): Promise<Record<string, Record<string, number>>> {
  const clean = [...new Set(eventIds.map((id) => id.trim()).filter((id) => UUID.test(id)))];
  if (clean.length === 0) return {};
  return withUserContext(user, async (client) => {
    const demand: Record<string, Record<string, number>> = {};
    const result = await client.query<{ event_id: string; starts_at: Date | string; seats: number }>(
      `SELECT r.event_id::text AS event_id, r.starts_at,
              COALESCE(SUM(${occupiedSeatsSql("e.experience_category", "r.group_size")}), 0)::int AS seats
       FROM booking_requests r
       JOIN events e ON e.id = r.event_id
       WHERE r.event_id = ANY($1::uuid[])
         AND r.status::text <> ALL($2::text[])
       GROUP BY r.event_id, r.starts_at`,
      [clean, inactiveSeatStatuses()],
    );
    for (const row of result.rows) {
      const key = instantKey(row.starts_at instanceof Date ? row.starts_at.toISOString() : String(row.starts_at));
      if (!key) continue;
      const bucket = demand[row.event_id] ?? {};
      bucket[key] = Number(row.seats ?? 0);
      demand[row.event_id] = bucket;
    }
    return demand;
  });
}
