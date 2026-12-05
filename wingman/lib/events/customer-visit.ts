/**
 * Customer date/time options for one published listing.
 * Open booking does not read events.availability. Google hours are optional.
 */
import { getPool } from "@/lib/db";
import { readSchedule } from "@/lib/events/availability";
import {
  buildBookingVisit,
  fromClockText,
  isFixedListing,
  type BookingVisit,
  type HoursBook,
} from "@/lib/events/booking-choices";
import { readHoursBook, refreshVenueHours } from "@/lib/places/schedule-store";

export type CustomerVisitInput = {
  venueId?: string | null;
  category?: string | null;
  sourceSlug?: string | null;
  name?: string | null;
  eventId?: string | null;
  localDate?: string | null;
  localTimeText?: string | null;
  timeTba?: boolean;
  scheduleStatus?: string | null;
  bookingMode?: string | null;
  availability?: unknown;
  availabilityRules?: unknown;
};

export function calendarDate(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

async function hoursFor(venueId: string | null | undefined): Promise<HoursBook | null> {
  if (!venueId) return null;
  try {
    await refreshVenueHours(venueId);
  } catch {
    // A Google outage must not hide the date picker.
  }
  try {
    return await readHoursBook(venueId);
  } catch {
    return null;
  }
}

async function occurrencesFor(input: CustomerVisitInput): Promise<Array<{ id: string; date: string; time: string }>> {
  if (!isFixedListing(input.sourceSlug) || !input.venueId || !input.name) return [];
  try {
    const result = await getPool().query<{ id: string; local_date: string | null; local_time_text: string | null }>(
      `SELECT e.id::text AS id,
              to_char(e.local_date, 'YYYY-MM-DD') AS local_date,
              e.local_time_text
         FROM events e
         JOIN event_sources s ON s.id = e.primary_source_id
        WHERE e.venue_id = $1::uuid
          AND e.name = $2
          AND s.slug = $3
          AND e.merged_into_id IS NULL
          AND COALESCE(e.stale, false) = false
          AND e.hidden_at IS NULL
          AND COALESCE(e.booking_status, '') <> 'CANCELLED'
          AND e.starts_at > now() - interval '12 hours'
        ORDER BY e.starts_at
        LIMIT 12`,
      [input.venueId, input.name, input.sourceSlug],
    );
    return result.rows.flatMap((row) => {
      const date = calendarDate(row.local_date);
      const time = fromClockText(row.local_time_text);
      if (!date || !time || time === "00:45") return [];
      return [{ id: row.id, date, time }];
    });
  } catch {
    return [];
  }
}

export async function visitForCustomer(input: CustomerVisitInput): Promise<BookingVisit> {
  const hours = await hoursFor(input.venueId);
  const savedSource = readSchedule(input.availabilityRules) ?? readSchedule(input.availability);
  // booking_mode without a saved schedule is missing optional data, so the listing stays open.
  // A saved schedule with booking turned on keeps Andy's times, including an explicit empty release.
  const mode = savedSource?.bookingEnabled === true ? "availability" : "open";
  const savedSlots =
    mode === "availability"
      ? (savedSource?.slots ?? [])
          .filter((slot) => slot.enabled)
          .map((slot) => ({ id: slot.id, date: slot.date, time: slot.time, enabled: true }))
      : [];
  const occurrences = mode === "open" ? await occurrencesFor(input) : [];
  const timeText = input.timeTba ? null : input.localTimeText;
  return buildBookingVisit({
    category: input.category,
    sourceSlug: input.sourceSlug,
    timeTba: Boolean(input.timeTba) || /tbd|tba|unknown/i.test(String(input.localTimeText ?? "")),
    scheduleStatus: input.scheduleStatus,
    localDate: calendarDate(input.localDate),
    localTimeText: timeText,
    hours,
    mode,
    savedSlots,
    occurrenceId: input.eventId,
    occurrences,
  });
}

export function scheduleFromVisit(visit: BookingVisit) {
  return {
    configured: visit.mode === "availability",
    bookingEnabled: visit.mode !== "availability" || visit.slots.length > 0,
    slots: visit.slots.map((slot) => ({
      id: slot.id,
      date: slot.date,
      time: slot.time,
      timeLabel: slot.timeLabel,
      startsAt: slot.startsAt,
      capacity: 0,
      enabled: true,
      sold: 0,
      remaining: 1,
      full: false,
      past: false,
      bookable: slot.bookable,
    })),
  };
}
