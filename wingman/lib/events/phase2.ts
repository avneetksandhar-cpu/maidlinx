/**
 * Phase 2 (Andy PDF §3) pure helpers for event capacity, booking cutoff, duplication
 * and per-listing price type. No I/O so they are unit-testable.
 */
import { isPriceType, type PriceType } from "@/lib/catalog/pricing";

/** Nightclub guest-list fallback when an event has no explicit capacity. */
export const NIGHTCLUB_DEFAULT_CAPACITY = 5;

/**
 * Capacity that applies to an event. An explicit `capacity` always wins;
 * nightclub listings fall back to the 5-person guest list; everything else is unlimited (null).
 */
export function effectiveCapacity(
  capacity: number | null | undefined,
  experienceCategory: string | null | undefined,
): number | null {
  if (typeof capacity === "number" && Number.isInteger(capacity) && capacity >= 1) return capacity;
  return experienceCategory === "nightclub" ? NIGHTCLUB_DEFAULT_CAPACITY : null;
}

/** Seats left. Null capacity means unlimited (null remaining). Never negative. */
export function remainingSeats(capacity: number | null, sold: number): number | null {
  if (capacity == null) return null;
  const used = Number.isFinite(sold) && sold > 0 ? Math.floor(sold) : 0;
  return Math.max(0, capacity - used);
}

export function isSoldOut(capacity: number | null, sold: number): boolean {
  const left = remainingSeats(capacity, sold);
  return left != null && left <= 0;
}

/** Match Discover listing: 6h after start when no explicit booking_cutoff_at. */
const LISTING_BOOKING_GRACE_MS = 6 * 60 * 60 * 1000;

/** True when bookings are closed: now >= explicit cutoff, else start + 6h grace. */
export function bookingCutoffPassed(
  bookingCutoffAt: Date | string | null | undefined,
  startsAt: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  const parse = (value: Date | string | null | undefined): Date | null => {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const explicit = parse(bookingCutoffAt);
  if (explicit) return now.getTime() >= explicit.getTime();
  const start = parse(startsAt);
  if (!start) return false;
  return now.getTime() >= start.getTime() + LISTING_BOOKING_GRACE_MS;
}

/** Duplicate external id: `{old}-dup-{ts}`, kept inside the 80-char id budget. */
export function duplicateExternalId(oldExternalId: string, ts: number = Date.now()): string {
  const suffix = `-dup-${ts}`;
  const base = String(oldExternalId || "event").slice(0, Math.max(1, 80 - suffix.length));
  return `${base}${suffix}`;
}

export const DUPLICATE_EXTERNAL_ID_PATTERN = /^.+-dup-\d+$/;

/** Listing price type beats the catalog product price type when set. */
export function resolveEventPriceType(
  eventPriceType: unknown,
  catalogPriceType: PriceType | null | undefined,
): PriceType | null {
  if (isPriceType(eventPriceType)) return eventPriceType;
  return catalogPriceType ?? null;
}

/** Validate max guests (1–2). Returns an error string or null. */
export function maxGuestsError(value: number | null | undefined): string | null {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < 1 || value > 2) return "Max guests must be 1 or 2.";
  return null;
}

export function capacityError(value: number | null | undefined): string | null {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < 1) return "Capacity must be a whole number of at least 1.";
  return null;
}

const EASTERN = "America/New_York";

function easternOffsetMs(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** ISO timestamp → "YYYY-MM-DDTHH:mm" in Eastern, for `datetime-local` inputs. */
export function isoToEasternInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const shifted = new Date(date.getTime() + easternOffsetMs(date));
  return shifted.toISOString().slice(0, 16);
}

/** "HH:mm" in Eastern for a stored timestamp (time input value). */
export function isoToEasternTime(iso: string | null | undefined): string {
  const value = isoToEasternInput(iso);
  return value ? value.slice(11, 16) : "";
}

/** "YYYY-MM-DDTHH:mm" (Eastern wall clock) → UTC ISO string, DST-safe. Null when invalid. */
export function easternInputToIso(value: string | null | undefined): string | null {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return null;
  const wall = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  let guess = wall - easternOffsetMs(new Date(wall));
  guess = wall - easternOffsetMs(new Date(guess));
  const out = new Date(guess);
  return Number.isNaN(out.getTime()) ? null : out.toISOString();
}
