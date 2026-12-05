/**
 * Booking party model.
 * Nightclub and yacht are 1 person. Dinner is 1 or 2 people.
 * Pool Party and other categories stay 1 or 2.
 * Nightclub venue nights additionally share a 5-person guest list.
 * Occupied seats for nightclub and yacht use 1. Dinner uses the stored guest count.
 */
import { fixedPartySize } from "@/lib/catalog/party-size";

export const USER_PARTY_MAX = 2;
export const VENUE_GUEST_CAP = 5;

const OCCUPYING = [
  "payment_pending",
  "paid",
  "awaiting_wingman_assignment",
  "wingman_assigned",
  "confirmed",
  "in_progress",
] as const;

export function occupyingStatuses(): readonly string[] {
  return OCCUPYING;
}

export function partyPeople(guestCount: number, quantity = 1): number {
  return guestCount * Math.max(1, quantity);
}

/** Hard cap for categories that still choose a party size. Nightclub and yacht use a fixed size of 1. */
export function bookingPartyError(guestCount: number, quantity = 1): string | null {
  if (!Number.isInteger(guestCount) || guestCount < 1) return "Guest count must be at least 1.";
  if (partyPeople(guestCount, quantity) > USER_PARTY_MAX) {
    return "You can bring at most one guest. Party size is 1 or 2.";
  }
  return null;
}

/** @deprecated Prefer bookingPartyError — same 1–2 party cap for every Wingman experience. */
export function nightclubPartyError(guestCount: number, quantity = 1): string | null {
  return bookingPartyError(guestCount, quantity);
}

export function userPartyError(already: number, adding: number): string | null {
  if (already + adding > USER_PARTY_MAX) {
    return "You can bring at most one guest. Party size is 1 or 2.";
  }
  return null;
}

type GuestListItem = {
  catalogSlug?: string | null;
  eventId?: string | null;
  guestCount: number;
  kind?: string | null;
};

/**
 * Block overbooking. Per-event `capacity` (events.capacity) wins when set and counts only that
 * event's occupying bookings. Nightclub listings without a capacity keep the shared 5-person
 * venue-night guest list. Also enforces events.max_guests and the 1–2 party cap.
 */
export async function assertNightclubGuestList(userId: string, items: GuestListItem[]): Promise<void> {
  const { getSql } = await import("@/lib/neon");
  const byEvent = new Map<string, { adding: number; nightclub: boolean; maxGuest: number }>();
  for (const item of items) {
    const seats = fixedPartySize(item.catalogSlug) ?? item.guestCount;
    const party = bookingPartyError(seats, 1);
    if (party) throw new Error(party);
    if (!item.eventId) continue;
    if (item.kind === "vip_table") continue;
    if (!/^[0-9-a-f-]{36}$/i.test(item.eventId)) continue;
    const entry = byEvent.get(item.eventId) ?? { adding: 0, nightclub: false, maxGuest: 0 };
    entry.adding += seats;
    entry.maxGuest = Math.max(entry.maxGuest, seats);
    if (item.catalogSlug === "nightclub") entry.nightclub = true;
    byEvent.set(item.eventId, entry);
  }
  const sql = getSql();
  for (const [eventId, { adding, nightclub, maxGuest }] of byEvent) {
    const rows = (await sql`
      SELECT
        target.capacity AS capacity,
        target.max_guests AS max_guests,
        target.experience_category AS experience_category,
        COALESCE(SUM(CASE
          WHEN lower(coalesce(e.experience_category, '')) IN ('nightclub', 'nightlife') THEN 1
          WHEN lower(coalesce(e.experience_category, '')) = 'yacht' THEN 1
          ELSE coalesce(r.group_size, 0)
        END) FILTER (WHERE r.event_id = target.id), 0)::int AS event_people,
        COALESCE(SUM(CASE
          WHEN lower(coalesce(e.experience_category, '')) IN ('nightclub', 'nightlife') THEN 1
          WHEN lower(coalesce(e.experience_category, '')) = 'yacht' THEN 1
          ELSE coalesce(r.group_size, 0)
        END) FILTER (
          WHERE (e.starts_at AT TIME ZONE 'America/New_York')::date
                = (target.starts_at AT TIME ZONE 'America/New_York')::date
            AND (
              (target.venue_id IS NOT NULL AND e.venue_id = target.venue_id)
              OR (target.venue_id IS NULL AND e.id = target.id)
            )
        ), 0)::int AS venue_people,
        COALESCE(SUM(CASE
          WHEN lower(coalesce(e.experience_category, '')) IN ('nightclub', 'nightlife') THEN 1
          WHEN lower(coalesce(e.experience_category, '')) = 'yacht' THEN 1
          ELSE coalesce(r.group_size, 0)
        END) FILTER (
          WHERE r.customer_id = ${userId}::uuid
            AND (e.starts_at AT TIME ZONE 'America/New_York')::date
                = (target.starts_at AT TIME ZONE 'America/New_York')::date
            AND (
              (target.venue_id IS NOT NULL AND e.venue_id = target.venue_id)
              OR (target.venue_id IS NULL AND e.id = target.id)
            )
        ), 0)::int AS user_people
      FROM events target
      LEFT JOIN events e
        ON e.id = target.id
        OR (
          target.venue_id IS NOT NULL
          AND e.venue_id = target.venue_id
          AND (e.starts_at AT TIME ZONE 'America/New_York')::date
              = (target.starts_at AT TIME ZONE 'America/New_York')::date
        )
      LEFT JOIN booking_requests r
        ON r.event_id = e.id
       AND COALESCE(r.is_test_fixture, false) = false
       AND r.status IN (
         'payment_pending', 'paid', 'awaiting_wingman_assignment',
         'wingman_assigned', 'confirmed', 'in_progress'
       )
      WHERE target.id = ${eventId}::uuid
      GROUP BY target.id, target.capacity, target.max_guests, target.experience_category
    `) as Array<{
      capacity: number | null;
      max_guests: number | null;
      experience_category: string | null;
      event_people: number;
      venue_people: number;
      user_people: number;
    }>;
    const row = rows[0];
    if (!row) continue;
    const eventMax = row.max_guests == null ? null : Number(row.max_guests);
    if (fixedPartySize(row.experience_category) == null && eventMax != null && maxGuest > eventMax) {
      throw new Error(
        `This experience allows at most ${eventMax} ${eventMax === 1 ? "guest" : "guests"} per booking.`,
      );
    }
    const capacity = row.capacity == null ? null : Number(row.capacity);
    if (capacity != null) {
      const forEvent = venueCapacityError(Number(row.event_people ?? 0), adding, capacity);
      if (forEvent) throw new Error(forEvent);
      if (nightclub) {
        const forUser = userPartyError(Number(row.user_people ?? 0), adding);
        if (forUser) throw new Error(forUser);
      }
      continue;
    }
    if (!nightclub) continue;
    const forUser = userPartyError(Number(row.user_people ?? 0), adding);
    if (forUser) throw new Error(forUser);
    const forVenue = venueCapacityError(Number(row.venue_people ?? 0), adding);
    if (forVenue) throw new Error(forVenue);
  }
}

/** Remaining guest-list seats for one night. Null means the count was not loaded. */
export function spotsAvailableCopy(remaining: number | null): string | null {
  if (remaining == null || !Number.isInteger(remaining) || remaining < 0) return null;
  if (remaining === 0) return "No spots available";
  if (remaining === 1) return "Only 1 spot available";
  return `Only ${remaining} spots available`;
}

/**
 * Remaining seats for many events. Missing ids are omitted, not treated as zero.
 * Per-event `capacity` wins and counts only that event's bookings. Without a capacity the
 * nightclub path uses the shared venue-night guest list (`defaultCap`, 5). Pass
 * `defaultCap: null` to return only events that have an explicit capacity.
 */
export async function remainingVenueSpotsMap(
  eventIds: string[],
  opts: { defaultCap?: number | null } = {},
): Promise<Map<string, number>> {
  const defaultCap = opts.defaultCap === undefined ? VENUE_GUEST_CAP : opts.defaultCap;
  const ids = [...new Set(eventIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  const spots = new Map<string, number>();
  if (ids.length === 0) return spots;
  const { getSql } = await import("@/lib/neon");
  const sql = getSql();
  const rows = (await sql`
    SELECT target.id::text AS id,
      target.capacity AS capacity,
      COALESCE((
        SELECT SUM(CASE
          WHEN lower(coalesce(e.experience_category, '')) IN ('nightclub', 'nightlife') THEN 1
          WHEN lower(coalesce(e.experience_category, '')) = 'yacht' THEN 1
          ELSE coalesce(r.group_size, 0)
        END)::int
        FROM booking_requests r
        JOIN events e ON e.id = r.event_id
        WHERE COALESCE(r.is_test_fixture, false) = false
          AND r.status IN (
            'payment_pending', 'paid', 'awaiting_wingman_assignment',
            'wingman_assigned', 'confirmed', 'in_progress'
          )
          AND (
            (target.capacity IS NOT NULL AND e.id = target.id)
            OR (
              target.capacity IS NULL
              AND (e.starts_at AT TIME ZONE 'America/New_York')::date
                  = (target.starts_at AT TIME ZONE 'America/New_York')::date
              AND (
                (target.venue_id IS NOT NULL AND e.venue_id = target.venue_id)
                OR (target.venue_id IS NULL AND e.id = target.id)
              )
            )
          )
      ), 0)::int AS used_people
    FROM events target
    WHERE target.id::text = ANY(${ids})
  `) as Array<{ id: string; capacity: number | null; used_people: number }>;
  for (const row of rows) {
    const used = Number(row.used_people ?? 0);
    if (!Number.isInteger(used) || used < 0) continue;
    const cap = row.capacity == null ? defaultCap : Number(row.capacity);
    if (cap == null) continue;
    spots.set(String(row.id), Math.max(0, cap - used));
  }
  return spots;
}

export async function remainingVenueSpots(eventId: string): Promise<number | null> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return null;
  try {
    const map = await remainingVenueSpotsMap([eventId]);
    return map.has(eventId) ? (map.get(eventId) ?? null) : null;
  } catch {
    return null;
  }
}

export function venueCapacityError(
  already: number,
  adding: number,
  cap: number = VENUE_GUEST_CAP,
): string | null {
  if (already + adding > cap) {
    const left = Math.max(0, cap - already);
    if (left === 0) {
      return cap === VENUE_GUEST_CAP
        ? "This venue is full. The guest list holds 5 people."
        : "This experience is sold out.";
    }
    return cap === VENUE_GUEST_CAP
      ? `This venue has room for ${left} more ${left === 1 ? "person" : "people"}. The guest list holds 5.`
      : `This experience has room for ${left} more ${left === 1 ? "person" : "people"}.`;
  }
  return null;
}
