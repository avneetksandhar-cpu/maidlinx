/**
 * Phone event desk helpers. Pure: no database writes, no Stripe calls.
 * Booking alerts and door rows are derived from existing payment records.
 */
import { readSchedule, type AvailabilitySlot, type EventSchedule } from "@/lib/events/availability";
import { isManualAdminListing } from "@/lib/events/sync-policy";
import { addCalendarDays, formatInTimeZone, wallTimeInZoneToUtc } from "@/lib/events/timezone";

export const PRODUCTION_BOOK_ORIGIN = "https://wingman-app.com";
export const BOOKING_ALERT_WINDOW_DAYS = 7;

export type DeskStatus = "Draft" | "Live" | "Paused";
export type PaymentMode = "test" | "live" | "unknown";

export type BookingAlert = {
  paymentId: string;
  /** Booking request this payment belongs to. Alerts open this exact record. */
  requestId?: string;
  eventId: string;
  guests: number;
  mode: PaymentMode;
  confirmedAt: string;
};

const CONFIRMED_PAID = new Set([
  "paid",
  "awaiting_wingman_assignment",
  "wingman_assigned",
  "confirmed",
  "in_progress",
  "completed",
]);

export function confirmedPaidStatuses(): string[] {
  return [...CONFIRMED_PAID];
}

/** Seats that do not count toward open-seat occupancy. */
export function inactiveSeatStatuses(): string[] {
  return ["draft", "cancelled", "refunded"];
}

export function productionBookNowUrl(eventId: string): string {
  return `${PRODUCTION_BOOK_ORIGIN}/experience/${encodeURIComponent(eventId)}`;
}

/**
 * Stripe mode from the payment's own ids.
 * Test checkout sessions are `cs_test_…`; live sessions are `cs_live_…`.
 * A bare `pi_…` id does not say which mode created it.
 */
export function paymentModeFromStripeIds(
  sessionId: string | null | undefined,
  intentId: string | null | undefined,
): PaymentMode {
  const session = String(sessionId ?? "");
  const intent = String(intentId ?? "");
  if (session.startsWith("cs_test_") || intent.startsWith("pi_test_")) return "test";
  if (session.startsWith("cs_live_") || intent.startsWith("pi_live_")) return "live";
  return "unknown";
}

export function paymentModeLabel(mode: PaymentMode): string {
  if (mode === "test") return "Test";
  if (mode === "live") return "Live";
  return "Unlabeled";
}

export function deskStatus(event: {
  discovery_status?: unknown;
  hidden_at?: unknown;
  archived?: unknown;
  booking_status_note?: unknown;
}): DeskStatus {
  if (String(event.booking_status_note ?? "").startsWith("BOOKINGS_PAUSED")) return "Paused";
  const hidden = Boolean(event.hidden_at) || event.archived === true;
  const discovery = String(event.discovery_status ?? "");
  if (!hidden && (discovery === "discovery_ready" || discovery === "bookable")) return "Live";
  return "Draft";
}

export function eventCoverUrl(event: { image_url?: unknown }): string {
  const own = String(event.image_url ?? "").trim();
  if (own.startsWith("http://") || own.startsWith("https://") || own.startsWith("/photos/")) return own;
  return "";
}

/** Draft listings with no cover of their own. Venue fallback photos do not clear the warning. */
export function draftMissingPhoto(event: {
  image_url?: unknown;
  discovery_status?: unknown;
  hidden_at?: unknown;
  archived?: unknown;
}): boolean {
  if (event.hidden_at || event.archived === true) return false;
  const discovery = String(event.discovery_status ?? "");
  if (discovery === "discovery_ready" || discovery === "bookable" || discovery === "cancelled" || discovery === "expired") {
    return false;
  }
  return !eventCoverUrl(event);
}

export function isImportQueueEvent(event: {
  import_status?: unknown;
  source_slug?: unknown;
  external_id?: unknown;
  hidden_at?: unknown;
  archived?: unknown;
  discovery_status?: unknown;
}): boolean {
  if (event.hidden_at || event.archived === true) return false;
  const discovery = String(event.discovery_status ?? "");
  if (discovery === "cancelled" || discovery === "expired") return false;
  if (String(event.import_status ?? "") !== "pending") return false;
  return !isManualAdminListing({
    sourceSlug: event.source_slug == null ? null : String(event.source_slug),
    externalId: event.external_id == null ? null : String(event.external_id),
  });
}

/** Date columns stay on the calendar day they were stored as, including UTC-midnight JSON. */
function dateColumnDay(value: unknown): string {
  const raw = value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : String(value ?? "").trim();
  return raw.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "";
}

function instantDay(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return formatInTimeZone(value).date;
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return "";
  return formatInTimeZone(parsed).date;
}

/** True when the listing start, local date, or any saved slot falls on this America/New_York day. */
export function eventHappensOn(
  event: { availability?: unknown; starts_at?: unknown; local_date?: unknown },
  day: string,
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const schedule = readSchedule(event.availability);
  if (schedule?.slots.some((slot) => slot.date === day)) return true;
  if (instantDay(event.starts_at) === day) return true;
  if (dateColumnDay(event.local_date) === day) return true;
  return false;
}

export function eventIsTonight(
  event: { availability?: unknown; starts_at?: unknown; local_date?: unknown },
  now = new Date(),
): boolean {
  return eventHappensOn(event, formatInTimeZone(now).date);
}

/** Earlier America/New_York start times sort first. Unknown starts sink to the end. */
export function tonightStartSortKey(
  event: { availability?: unknown; starts_at?: unknown; local_date?: unknown },
  now = new Date(),
): number {
  const day = formatInTimeZone(now).date;
  if (event.starts_at) {
    const start = event.starts_at instanceof Date ? event.starts_at : new Date(String(event.starts_at));
    if (!Number.isNaN(start.getTime()) && formatInTimeZone(start).date === day) return start.getTime();
  }
  const schedule = readSchedule(event.availability);
  const slot = schedule?.slots
    .filter((item) => item.date === day && item.enabled !== false)
    .slice()
    .sort((a, b) => a.time.localeCompare(b.time))[0];
  if (slot) {
    const instant = wallTimeInZoneToUtc(slot.date, slot.time);
    if (instant) return instant.getTime();
  }
  return Number.MAX_SAFE_INTEGER;
}

/** Internal admin path to restore after opening a booking. Rejects off-site values. */
export function safeDeskReturn(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw.startsWith("/admin") && !raw.startsWith("/operator")) return "";
  if (raw.startsWith("//") || raw.includes("://") || raw.includes("\\") || raw.includes("\n")) return "";
  return raw.slice(0, 300);
}

export function openSeats(capacity: number, bookedGuests: number): { capacity: number; booked: number; remaining: number } {
  const cap = Number.isInteger(capacity) && capacity > 0 ? capacity : 0;
  const booked = Number.isFinite(bookedGuests) && bookedGuests > 0 ? Math.floor(bookedGuests) : 0;
  return { capacity: cap, booked, remaining: Math.max(0, cap - booked) };
}

export function shiftScheduleDays(
  schedule: EventSchedule | null,
  days: number,
  nextId: (slot: AvailabilitySlot, date: string) => string = (slot, date) => `${date}T${slot.time}`,
): EventSchedule | null {
  if (!schedule) return null;
  return {
    bookingEnabled: schedule.bookingEnabled === true,
    slots: schedule.slots.map((slot) => {
      const date = addCalendarDays(slot.date, days);
      return {
        ...slot,
        id: nextId(slot, date).slice(0, 80),
        date,
      };
    }),
  };
}

/** One alert per payment id. Later rows for the same payment are webhook retries, not new bookings. */
export function uniqueBookingAlerts(rows: BookingAlert[]): BookingAlert[] {
  const seen = new Set<string>();
  const out: BookingAlert[] = [];
  for (const row of rows) {
    if (!row.paymentId || seen.has(row.paymentId)) continue;
    seen.add(row.paymentId);
    out.push(row);
  }
  return out.sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
}

export function isCancelledDoorStatus(status: string): boolean {
  return status === "cancelled" || status === "refunded";
}

export type DoorArrivalSummary = {
  arrivedParties: number;
  activeParties: number;
  arrivedGuests: number;
};

/**
 * Arrived parties among bookings that are still active.
 * A stamp left on a cancelled or refunded row does not count.
 */
export function doorArrivalSummary(
  bookings: Array<{ cancelled: boolean; partySize: number; arrivedAt: string | null }>,
): DoorArrivalSummary {
  let activeParties = 0;
  let arrivedParties = 0;
  let arrivedGuests = 0;
  for (const booking of bookings) {
    if (booking.cancelled) continue;
    activeParties += 1;
    if (!booking.arrivedAt) continue;
    arrivedParties += 1;
    const size = Number(booking.partySize);
    if (Number.isFinite(size) && size > 0) arrivedGuests += Math.floor(size);
  }
  return { arrivedParties, activeParties, arrivedGuests };
}

export function anchorEasternDate(input: {
  startsAt?: Date | string | null;
  localDate?: unknown;
  schedule?: EventSchedule | null;
}): string {
  if (input.startsAt) {
    const date = input.startsAt instanceof Date ? input.startsAt : new Date(String(input.startsAt));
    if (!Number.isNaN(date.getTime())) return formatInTimeZone(date).date;
  }
  const local = dateColumnDay(input.localDate);
  if (local) return local;
  return input.schedule?.slots[0]?.date ?? "";
}
