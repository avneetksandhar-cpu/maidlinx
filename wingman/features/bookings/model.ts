import { hasPaidReceipt } from "@/lib/account/history";
import { bookingNeedsPayment } from "@/lib/orders/payment-state";
import { fixedPartySize } from "@/lib/catalog/party-size";
import { chargesPerGuest, dollarsFromCents, experienceLineCharge, isAgreedSlug } from "@/lib/catalog/pricing";

const TZ = "America/New_York";
const BOOKED = new Set(["paid", "confirmed", "in_progress", "completed"]);

/** Same window the server uses to keep a night "current" after its start. */
export const UPCOMING_WINDOW_MS = 6 * 60 * 60 * 1000;

const TERMINAL = new Set(["completed", "cancelled", "refunded", "disputed"]);
const RESERVATION_CONFIRMED = new Set(["confirmed", "wingman_assigned", "in_progress", "completed"]);
/** A night that was actually booked, even if the venue has not confirmed it yet. */
const SETTLED_BOOKING = new Set(["confirmed", "in_progress", "wingman_assigned", "paid", "awaiting_wingman_assignment"]);

export type CustomerBooking = {
  id: string;
  bookingId: string | null;
  title: string;
  startsAt: string;
  status: string;
  paymentStatus: string | null;
  venueName: string | null;
  amountCents: number | null;
  guestCount: number | null;
  partySizeNote?: string | null;
  catalogSlug: string | null;
  bookingKind: string | null;
  /** Operator's venue-confirmation track. Separate from payment and from booking status. */
  venueConfirmation?: string | null;
  imageUrl: string | null;
  imageAttribution: string | null;
  venuePhoto: string | null;
  eventId: string | null;
  wingmanName: string | null;
  paymentId: string | null;
  area: string | null;
  testLabel: string | null;
  source: string;
  endsAt?: string | null;
  venueAddress?: string | null;
  venueLatitude?: number | null;
  venueLongitude?: number | null;
  eventLatitude?: number | null;
  eventLongitude?: number | null;
  venueSlug?: string | null;
  drinkOption?: string | null;
  unavailable?: boolean;
  nightPassCode?: string | null;
  receiptUrl?: string | null;
  last4?: string | null;
  brand?: string | null;
  answers?: Array<{ label: string; value: string }>;
};

export function isBooked(item: Pick<CustomerBooking, "status" | "paymentStatus" | "bookingId">): boolean {
  if (item.paymentStatus === "paid" || item.paymentStatus === "refunded") return true;
  if (BOOKED.has(item.status)) return true;
  return (item.status === "cancelled" || item.status === "refunded") && Boolean(item.bookingId);
}

/** Confirmed on the reservation itself. Payment alone is not confirmation. */
export function isReservationConfirmed(status: string): boolean {
  return RESERVATION_CONFIRMED.has(status);
}

/** Future or still inside the 6-hour window, and not a closed night. */
export function isUpcomingExperience(item: Pick<CustomerBooking, "status" | "startsAt">, now = Date.now()): boolean {
  if (TERMINAL.has(item.status)) return false;
  const start = new Date(item.startsAt).getTime();
  if (Number.isNaN(start)) return false;
  return start >= now - UPCOMING_WINDOW_MS;
}

export function isUpcomingNight(item: Pick<CustomerBooking, "status" | "startsAt">, now = Date.now()): boolean {
  return isUpcomingExperience(item, now);
}

/**
 * Closed nights, and booked nights whose start is outside the 6-hour window.
 * An open request that was never booked stays out of Past.
 */
export function isPastExperience(item: Pick<CustomerBooking, "status" | "startsAt">, now = Date.now()): boolean {
  if (TERMINAL.has(item.status)) return true;
  if (!SETTLED_BOOKING.has(item.status)) return false;
  const start = new Date(item.startsAt).getTime();
  if (Number.isNaN(start)) return false;
  return start < now - UPCOMING_WINDOW_MS;
}

/** Still waiting on venue, admin, or Wingman confirmation. */
export function isConfirmationRequest(item: Pick<CustomerBooking, "status">): boolean {
  if (TERMINAL.has(item.status)) return false;
  if (item.status === "confirmed" || item.status === "in_progress" || item.status === "wingman_assigned") return false;
  return true;
}

export function byStart(direction: "asc" | "desc") {
  const sign = direction === "asc" ? 1 : -1;
  return (a: { startsAt: string }, b: { startsAt: string }) => {
    const left = new Date(a.startsAt).getTime();
    const right = new Date(b.startsAt).getTime();
    const leftOk = !Number.isNaN(left);
    const rightOk = !Number.isNaN(right);
    if (leftOk && rightOk) return (left - right) * sign;
    if (leftOk) return -1;
    if (rightOk) return 1;
    return 0;
  };
}

/** Honest badge. Paid or requested is Pending until the reservation status is confirmed. */
export function experienceStatusLabel(status: string): string {
  switch (status) {
    case "confirmed":
      return "Confirmed";
    case "in_progress":
      return "Tonight";
    case "wingman_assigned":
      return "Wingman assigned";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "refunded":
      return "Refunded";
    case "disputed":
      return "Disputed";
    default:
      return "Pending";
  }
}

export function bookingStatusLabel(status: string): string {
  return experienceStatusLabel(status);
}

export function experienceCategory(slug: string | null | undefined, kind: string | null | undefined): string | null {
  if (slug === "nightclub") return "Nightclub";
  if (slug === "dinner") return "Dinner";
  if (slug === "yacht") return "Yacht Experience";
  if (kind === "vip_table") return "VIP table";
  return null;
}

/** Category badge for hero overlays — matches design copy. */
export function experienceCategoryBadge(slug: string | null | undefined, kind: string | null | undefined): string | null {
  const base = experienceCategory(slug, kind);
  if (!base) return null;
  if (slug === "nightclub") return "Nightclub Experience";
  if (slug === "dinner") return "Dinner Experience";
  return base;
}

export function guestLabel(count: number | null | undefined): string | null {
  if (count == null || !Number.isInteger(count) || count < 1) return null;
  return count === 1 ? "1 Guest" : `${count} Guests`;
}

export function nightParts(startsAt: string): { weekday: string; month: string; day: string; date: string; time: string } | null {
  const when = new Date(startsAt);
  if (Number.isNaN(when.getTime())) return null;
  return {
    weekday: when.toLocaleDateString("en-US", { weekday: "short", timeZone: TZ }).toUpperCase(),
    month: when.toLocaleDateString("en-US", { month: "short", timeZone: TZ }).toUpperCase(),
    day: when.toLocaleDateString("en-US", { day: "numeric", timeZone: TZ }),
    date: when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: TZ }),
    time: when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }),
  };
}

export function receiptHref(item: Pick<CustomerBooking, "id" | "paymentId" | "paymentStatus" | "amountCents">): string | null {
  if (!hasPaidReceipt({ paymentStatus: item.paymentStatus, amountCents: item.amountCents })) return null;
  return `/receipts/${item.paymentId || item.id}`;
}

export function bookAgainHref(item: Pick<CustomerBooking, "eventId" | "venueSlug">): string | null {
  if (item.eventId) return `/experience/${item.eventId}`;
  if (item.venueSlug) return `/place/${item.venueSlug}`;
  return null;
}

export function meetingMapHref(item: Pick<CustomerBooking, "venueAddress" | "venueLatitude" | "venueLongitude">): string | null {
  const address = item.venueAddress?.trim();
  if (address) return `https://maps.apple.com/?q=${encodeURIComponent(address)}`;
  if (
    item.venueLatitude != null &&
    item.venueLongitude != null &&
    Number.isFinite(item.venueLatitude) &&
    Number.isFinite(item.venueLongitude)
  ) {
    return `https://maps.apple.com/?daddr=${item.venueLatitude},${item.venueLongitude}`;
  }
  return null;
}

function finiteCoordinate(latitude?: number | null, longitude?: number | null): boolean {
  if (latitude == null || longitude == null) return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

/** In-app map for a booked event. Omitted when that event has no stored coordinates. */
export function bookingsMapHref(
  item: Pick<CustomerBooking, "eventId" | "venueLatitude" | "venueLongitude" | "eventLatitude" | "eventLongitude">,
): string | null {
  const id = item.eventId?.trim();
  if (!id) return null;
  const located =
    finiteCoordinate(item.eventLatitude, item.eventLongitude) ||
    finiteCoordinate(item.venueLatitude, item.venueLongitude);
  if (!located) return null;
  return `/map?event=${encodeURIComponent(id)}`;
}

const CONFIRMED_NIGHT = new Set(["confirmed", "wingman_assigned", "in_progress"]);

/** Next real night that is confirmed, assigned, or already underway. Pending stays out. */
export function nextConfirmedNight<T extends { status: string; startsAt: string }>(items: T[], now = Date.now()): T | null {
  return (
    items
      .filter((item) => CONFIRMED_NIGHT.has(item.status) && isUpcomingExperience(item, now))
      .sort(byStart("asc"))[0] ?? null
  );
}

/** Customer-facing booking # — prefer night pass code, else stable WM- from request id (same as mail). */
export function bookingReference(item: Pick<CustomerBooking, "id" | "bookingId" | "nightPassCode">): string {
  const pass = item.nightPassCode?.trim();
  if (pass) return pass;
  return `WM-${item.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

/** Facts already stored on a confirmed reservation. Pending nights get no itinerary. */
export function confirmedItinerary(item: Pick<
  CustomerBooking,
  "status" | "startsAt" | "venueName" | "venueAddress" | "guestCount" | "drinkOption" | "wingmanName"
>): string[] | null {
  if (!isReservationConfirmed(item.status)) return null;
  const when = nightParts(item.startsAt);
  const lines: string[] = [];
  if (when) lines.push(`${when.date} at ${when.time}`);
  const place = [item.venueName?.trim(), item.venueAddress?.trim()].filter(Boolean).join(", ");
  if (place) lines.push(place);
  const guests = guestLabel(item.guestCount);
  if (guests) lines.push(guests);
  const drink = item.drinkOption?.trim();
  if (drink) lines.push(drink);
  const wingman = item.wingmanName?.trim();
  if (wingman) lines.push(`Wingman: ${wingman}`);
  return lines.length > 0 ? lines : null;
}

function icsStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function icsEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** Calendar file from the stored start. End uses the event end, or the same 6-hour window. */
export function calendarIcs(item: Pick<CustomerBooking, "id" | "title" | "startsAt" | "endsAt" | "venueName" | "venueAddress">): string | null {
  const start = new Date(item.startsAt);
  if (Number.isNaN(start.getTime())) return null;
  let end = item.endsAt ? new Date(item.endsAt) : new Date(start.getTime() + UPCOMING_WINDOW_MS);
  if (Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
    end = new Date(start.getTime() + UPCOMING_WINDOW_MS);
  }
  const location = [item.venueName?.trim(), item.venueAddress?.trim()].filter(Boolean).join(", ");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Wingman//Bookings//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${item.id}@wingman-app.com`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsEscape(item.title || "Wingman booking")}`,
  ];
  if (location) lines.push(`LOCATION:${icsEscape(location)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
}

export function paymentStatusLabel(status: string | null | undefined): string | null {
  if (!status) return null;
  switch (status) {
    case "paid":
      return "Paid";
    case "refunded":
      return "Refunded";
    case "partially_refunded":
      return "Partially refunded";
    case "failed":
      return "Failed";
    case "pending":
    case "processing":
    case "open":
    case "requires_payment_method":
      return "Pending";
    default:
      return status.replaceAll("_", " ");
  }
}

/** Explain the stored charge from the booking amount (listing price), never a category fallback. */
export function storedFare(item: Pick<CustomerBooking, "catalogSlug" | "guestCount" | "amountCents">): { total: string; lines: string[] } | null {
  if (item.amountCents == null || item.amountCents < 0) return null;
  const total = dollarsFromCents(item.amountCents);
  if (!isAgreedSlug(item.catalogSlug) || item.guestCount == null || item.guestCount < 1) {
    return { total, lines: [] };
  }
  try {
    const fixed = fixedPartySize(item.catalogSlug);
    if (fixed != null) {
      // Stored amount stays the booking total. Historical guest counts are not rewritten here.
      return { total, lines: [guestLabel(item.guestCount)].filter((line): line is string => Boolean(line)) };
    }
    const unitCents = chargesPerGuest(item.catalogSlug)
      ? Math.round(item.amountCents / item.guestCount)
      : item.amountCents;
    if (!Number.isInteger(unitCents) || unitCents < 1) return { total, lines: [] };
    const charge = experienceLineCharge(
      { slug: item.catalogSlug, priceCents: unitCents },
      item.guestCount,
    );
    if (charge.lineCents !== item.amountCents) return { total, lines: [] };
    const guests = guestLabel(charge.guestCount);
    if (charge.perPerson) {
      return { total, lines: [`${dollarsFromCents(charge.unitCents)} per person`, guests].filter((line): line is string => Boolean(line)) };
    }
    return { total, lines: [`${dollarsFromCents(charge.unitCents)} per booking`, guests].filter((line): line is string => Boolean(line)) };
  } catch {
    return { total, lines: [] };
  }
}

// ---------------------------------------------------------------------------
// My Bookings tabs (Discover-matched: Upcoming / Past Experiences)
// ---------------------------------------------------------------------------

export type BookingTab = "upcoming" | "past";

export const BOOKING_TABS: ReadonlyArray<{ id: BookingTab; label: string }> = [
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
];

const CANCELLED = new Set(["cancelled", "refunded"]);
const AWAITING_PAYMENT_STATUS = new Set(["payment_pending", "accepted", "awaiting_customer", "draft"]);
const VISIBLE_BOOKED = new Set(["paid", "confirmed", "in_progress", "completed", "wingman_assigned", "awaiting_wingman_assignment"]);

/** Hide drafts that never reached checkout; keep anything paid, awaiting payment, or booked. */
export function isVisibleBooking(item: Pick<CustomerBooking, "status" | "paymentStatus" | "bookingId">): boolean {
  if (item.paymentStatus === "paid" || item.paymentStatus === "refunded" || item.paymentStatus === "checkout_created") return true;
  if (VISIBLE_BOOKED.has(item.status) || AWAITING_PAYMENT_STATUS.has(item.status)) return true;
  return CANCELLED.has(item.status) && Boolean(item.bookingId);
}

/** Unpaid and still eligible for Pay Now (checkout stays server-priced). */
export function isAwaitingPayment(item: Pick<CustomerBooking, "status" | "paymentStatus">): boolean {
  return bookingNeedsPayment({ status: item.status, paymentStatus: item.paymentStatus });
}

/**
 * Upcoming: open nights still inside the window (confirmed, unpaid, or awaiting confirmation).
 * Past Experiences: completed, cancelled/refunded, or any booking whose start is
 * outside the window (status is never rewritten to completed).
 * There is no customer “Requested” / Pending tab — badges carry that state on the card.
 */
export function bookingTab(
  item: Pick<CustomerBooking, "status" | "startsAt" | "paymentStatus">,
  now = Date.now(),
): BookingTab {
  if (CANCELLED.has(item.status)) return "past";
  if (TERMINAL.has(item.status)) return "past";
  const start = new Date(item.startsAt).getTime();
  const hasStart = !Number.isNaN(start);
  if (hasStart && start < now - UPCOMING_WINDOW_MS) return "past";
  return "upcoming";
}

export function bucketBookings<T extends Pick<CustomerBooking, "status" | "startsAt" | "paymentStatus" | "bookingId">>(
  items: T[],
  now = Date.now(),
): Record<BookingTab, T[]> {
  const out: Record<BookingTab, T[]> = { upcoming: [], past: [] };
  for (const item of items.filter(isVisibleBooking)) out[bookingTab(item, now)].push(item);
  out.upcoming.sort(byStart("asc"));
  out.past.sort(byStart("desc"));
  return out;
}

/** True when payment settled (webhook marked paid) even if the reservation is unconfirmed. */
export function isPaidBooking(item: Pick<CustomerBooking, "status" | "paymentStatus">): boolean {
  if (item.paymentStatus === "paid") return true;
  return ["paid", "awaiting_wingman_assignment", "wingman_assigned", "confirmed", "in_progress", "completed"].includes(item.status);
}

/**
 * Honest badge for cards and detail. Reservation reads Confirmed only on a confirmed status;
 * payment alone is "Paid · pending confirmation".
 */
export function bookingStatusBadge(
  item: Pick<CustomerBooking, "status" | "paymentStatus"> & { venueConfirmation?: string | null },
): string {
  if (CANCELLED.has(item.status) || item.status === "disputed") return experienceStatusLabel(item.status);
  if (isAwaitingPayment(item)) return "Awaiting payment";
  // Fulfillment track: only an operator-recorded venue confirmation reads Confirmed on a paid booking.
  if (isPaidBooking(item) && item.venueConfirmation === "confirmed" && !isReservationConfirmed(item.status)) return "Confirmed";
  if (isPaidBooking(item) && item.venueConfirmation === "declined") return "Action needed";
  if (isReservationConfirmed(item.status)) return experienceStatusLabel(item.status);
  if (isPaidBooking(item)) return "Paid · pending confirmation";
  return "Pending";
}

/** Dinner, nightclub, and yacht show the stored booking total. */
export function priceLabel(item: Pick<CustomerBooking, "catalogSlug" | "guestCount" | "amountCents">): { total: string; note: string | null } | null {
  const fare = storedFare(item);
  if (!fare) return null;
  const note = fare.lines.find((line) => /per (person|booking)/.test(line)) ?? null;
  return { total: fare.total, note };
}

export function calendarFilename(item: Pick<CustomerBooking, "id" | "title">): string {
  const slug = (item.title || "wingman")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "wingman"}-${item.id.slice(0, 8)}.ics`;
}

export function conciergeHref(item: Pick<CustomerBooking, "id" | "bookingId">): string {
  return `/booking/${encodeURIComponent(item.id)}/support`;
}
