/**
 * Bookable dates and times for one existing event.
 * Stored on events.availability. Null means the listing still uses its single start time.
 */
import { formatInTimeZone, wallTimeInZoneToUtc } from "@/lib/events/timezone";

export type AvailabilitySlot = {
  id: string;
  /** Miami calendar date, YYYY-MM-DD. */
  date: string;
  /** Miami wall time, HH:mm. */
  time: string;
  capacity: number;
  enabled: boolean;
};

export type EventSchedule = {
  bookingEnabled: boolean;
  slots: AvailabilitySlot[];
};

export type ScheduleSlotView = {
  id: string;
  date: string;
  time: string;
  timeLabel: string;
  startsAt: string;
  capacity: number;
  enabled: boolean;
  sold: number;
  remaining: number;
  full: boolean;
  past: boolean;
  bookable: boolean;
};

export type SlotSelection = {
  date: string | null;
  startsAt: string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Starting times Andy can edit before saving. Miami wall clock.
 * Dinner 7:00 PM and 9:45 PM. Nightclub 12:45 AM. Yacht noon and 4:00 PM.
 * Customers only see the slots he enables and saves.
 */
export const CATEGORY_PRESET_TIMES = {
  dinner: ["19:00", "21:45"],
  nightclub: ["00:45"],
  yacht: ["12:00", "16:00"],
} as const;

export function categoryPresetTimes(category: string | null | undefined): string[] {
  if (category === "dinner" || category === "nightclub" || category === "yacht") {
    return [...CATEGORY_PRESET_TIMES[category]];
  }
  return [];
}

/** "Fri, Nov 27 · 9:45 PM" in Miami, from a saved slot instant. */
export function miamiSlotLabel(startsAt: string | null | undefined): string {
  if (!startsAt) return "";
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return "";
  const parts = formatInTimeZone(date);
  const time = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  return `${miamiDateHeading(parts.date)} · ${clockLabel(time)}`;
}

export function clockLabel(time: string): string {
  const match = time.match(TIME_RE);
  if (!match) return time;
  const hour24 = Number(match[1]);
  const minute = match[2];
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute} ${suffix}`;
}

export function miamiDateHeading(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** "Friday, Nov 27" — the date Andy is editing, so Friday and Saturday stay distinct. */
export function miamiWeekdayHeading(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  const parts = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).formatToParts(new Date(Date.UTC(year, month - 1, day)));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("weekday")}, ${get("month")} ${get("day")}`;
}

export function miamiDateChip(isoDate: string): { weekday: string; monthDay: string } {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return { weekday: "", monthDay: isoDate };
  const parts = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).formatToParts(new Date(Date.UTC(year, month - 1, day)));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { weekday: get("weekday"), monthDay: `${get("month")} ${get("day")}` };
}

/** Minute-precision UTC key so a saved slot matches a booking timestamp. */
export function instantKey(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 16);
}

export function slotInstant(slot: { date: string; time: string }): string {
  const [hour, minute] = String(slot.time ?? "").split(":").map(Number);
  const instant = wallTimeInZoneToUtc(slot.date, hour, minute);
  return instant ? instant.toISOString() : "";
}

/** Null when this event has never had a schedule saved. */
export function readSchedule(value: unknown): EventSchedule | null {
  if (value == null || value === "") return null;
  if (typeof value === "string") {
    try {
      return readSchedule(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (!("slots" in record) && !("bookingEnabled" in record)) return null;
  const slots: AvailabilitySlot[] = [];
  const raw = Array.isArray(record.slots) ? record.slots : [];
  for (const item of raw) {
    const slot = readSlot(item);
    if (slot) slots.push(slot);
  }
  return {
    bookingEnabled: record.bookingEnabled === true,
    slots,
  };
}

function readSlot(value: unknown): AvailabilitySlot | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const date = String(row.date ?? "").slice(0, 10);
  const time = String(row.time ?? "").slice(0, 5);
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) return null;
  const capacity = Number(row.capacity);
  if (!Number.isInteger(capacity) || capacity < 1) return null;
  const id = String(row.id ?? `${date}T${time}`).trim().slice(0, 80);
  return {
    id: id || `${date}T${time}`,
    date,
    time,
    capacity,
    enabled: row.enabled !== false,
  };
}

export function validateSchedule(
  schedule: EventSchedule,
): { ok: true; value: EventSchedule } | { ok: false; error: string } {
  if (!Array.isArray(schedule.slots)) return { ok: false, error: "Add time slots as a list." };
  if (schedule.slots.length > 200) return { ok: false, error: "An event can have at most 200 time slots." };
  const seen = new Set<string>();
  const slots: AvailabilitySlot[] = [];
  for (const slot of schedule.slots) {
    if (!DATE_RE.test(slot.date)) return { ok: false, error: "Each slot needs a Miami date." };
    if (!TIME_RE.test(slot.time)) return { ok: false, error: "Each slot needs a Miami time." };
    if (!Number.isInteger(slot.capacity) || slot.capacity < 1) {
      return { ok: false, error: "Each slot needs a capacity of at least 1." };
    }
    const key = `${slot.date}T${slot.time}`;
    if (seen.has(key)) return { ok: false, error: "Two slots on this event share the same date and time." };
    seen.add(key);
    slots.push({
      id: slot.id?.trim().slice(0, 80) || key,
      date: slot.date,
      time: slot.time,
      capacity: slot.capacity,
      enabled: slot.enabled !== false,
    });
  }
  slots.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
  return { ok: true, value: { bookingEnabled: schedule.bookingEnabled === true, slots } };
}

export function scheduleViews(
  schedule: EventSchedule,
  soldByKey: Record<string, number>,
  now = new Date(),
): ScheduleSlotView[] {
  return schedule.slots.map((slot) => {
    const startsAt = slotInstant(slot);
    const sold = Math.max(0, soldByKey[instantKey(startsAt)] ?? 0);
    const remaining = Math.max(0, slot.capacity - sold);
    const past = new Date(startsAt).getTime() <= now.getTime();
    const full = remaining <= 0;
    return {
      id: slot.id,
      date: slot.date,
      time: slot.time,
      timeLabel: clockLabel(slot.time),
      startsAt,
      capacity: slot.capacity,
      enabled: slot.enabled,
      sold,
      remaining,
      full,
      past,
      bookable: schedule.bookingEnabled && slot.enabled && !past && !full,
    };
  });
}

/**
 * Changing the date drops the previous time. The same date keeps the time.
 */
export function selectionAfterDateChange(current: SlotSelection, nextDate: string): SlotSelection {
  if (current.date === nextDate) return current;
  return { date: nextDate, startsAt: null };
}

export function schedulePriceLine(input: {
  cents: number | null;
  perPerson: boolean;
  maxGuests: number | null;
  /** Exact party size for nightclub, yacht, and dinner. Omits the "up to" choice. */
  partySize?: number | null;
}): string {
  if (input.cents == null || !Number.isFinite(input.cents) || input.cents < 1) return "";
  const dollars = (input.cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: input.cents % 100 === 0 ? 0 : 2,
  });
  if (input.partySize != null && input.partySize >= 1) {
    const count = input.partySize;
    return `${dollars} total · ${count} ${count === 1 ? "guest" : "guests"}`;
  }
  if (input.perPerson) return `${dollars} per person`;
  const max = input.maxGuests != null && input.maxGuests >= 1 ? input.maxGuests : 2;
  return `${dollars} total · Up to ${max} guests`;
}

/** One display slot from the listing's existing start, used only when no schedule has been saved. */
export function legacySlotView(startsAt: string | null | undefined, now = new Date()): ScheduleSlotView | null {
  if (!startsAt) return null;
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return null;
  const parts = formatInTimeZone(date);
  const time = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  const past = date.getTime() <= now.getTime();
  return {
    id: "listing-start",
    date: parts.date,
    time,
    timeLabel: parts.timeText,
    startsAt: date.toISOString(),
    capacity: 0,
    enabled: true,
    sold: 0,
    remaining: 1,
    full: false,
    past,
    bookable: !past,
  };
}

/**
 * Customer-facing slots.
 * A saved schedule shows only enabled, upcoming times (full ones stay visible but not bookable).
 * No saved schedule falls back to the event's single start.
 */
export function customerSchedule(input: {
  availability: unknown;
  startsAt: string | null;
  soldByKey?: Record<string, number>;
  now?: Date;
}): { configured: boolean; bookingEnabled: boolean; slots: ScheduleSlotView[] } {
  const now = input.now ?? new Date();
  const saved = readSchedule(input.availability);
  if (!saved) {
    const legacy = legacySlotView(input.startsAt, now);
    return { configured: false, bookingEnabled: Boolean(legacy?.bookable), slots: legacy ? [legacy] : [] };
  }
  const views = scheduleViews(saved, input.soldByKey ?? {}, now).filter((slot) => slot.enabled && !slot.past);
  return { configured: true, bookingEnabled: saved.bookingEnabled, slots: saved.bookingEnabled ? views : [] };
}

export function resolveCheckoutStart(input: {
  availability: unknown;
  eventStartsAt: string | null;
  clientStartsAt: string | null;
  guestCount: number;
  soldByKey?: Record<string, number>;
  now?: Date;
}): { ok: true; startsAt: string | null } | { ok: false; error: string } {
  const now = input.now ?? new Date();
  const saved = readSchedule(input.availability);
  const enforce = Boolean(saved?.bookingEnabled && saved.slots.some((slot) => slot.enabled));
  if (!enforce) {
    const startsAt = input.clientStartsAt || input.eventStartsAt;
    if (startsAt && new Date(startsAt).getTime() <= now.getTime()) {
      return { ok: false, error: "That time has already passed." };
    }
    return { ok: true, startsAt: startsAt ?? null };
  }
  if (!saved || !input.clientStartsAt) {
    return { ok: false, error: "Choose a date and time." };
  }
  const wanted = instantKey(input.clientStartsAt);
  const match = saved.slots.find((slot) => instantKey(slotInstant(slot)) === wanted);
  if (!match) return { ok: false, error: "That time is not offered for this experience." };
  if (!match.enabled) return { ok: false, error: "That time is not available." };
  const startsAt = slotInstant(match);
  if (new Date(startsAt).getTime() <= (input.now ?? new Date()).getTime()) {
    return { ok: false, error: "That time has already passed." };
  }
  const sold = Math.max(0, input.soldByKey?.[instantKey(startsAt)] ?? 0);
  const guests = Number.isInteger(input.guestCount) && input.guestCount > 0 ? input.guestCount : 1;
  if (sold + guests > match.capacity) {
    return { ok: false, error: "That time is full." };
  }
  return { ok: true, startsAt };
}
