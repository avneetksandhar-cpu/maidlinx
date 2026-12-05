import type { AgreedSlug } from "@/lib/catalog/pricing";
import { normalizeOperatingHours, type OperatingHours, type WeekdayKey } from "@/lib/admin/venue-categories";
import { addCalendarDays, miamiCalendarDate, wallTimeInZoneToUtc, weekdayInZone } from "@/lib/events/timezone";

export type BookingSlot = { date: string; startsAt: string; timeText: string };

const WEEKDAY_BY_INDEX: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function clock12(value: string): string {
  const [hourRaw, minuteRaw] = value.split(":").map(Number);
  const suffix = hourRaw >= 12 ? "PM" : "AM";
  const hour = hourRaw % 12 === 0 ? 12 : hourRaw % 12;
  const minute = String(minuteRaw).padStart(2, "0");
  return minute === "00" ? `${hour}:00 ${suffix}` : `${hour}:${minute} ${suffix}`;
}

function slotAt(date: string, hour: number, minute: number, timeText: string): BookingSlot {
  const instant = wallTimeInZoneToUtc(date, hour, minute);
  return {
    date,
    startsAt: instant ? instant.toISOString() : "",
    timeText,
  };
}

/** Next Friday or Saturday, matching the Andy import dinner/nightclub day rule. */
function nextFriSat(now: Date): string {
  const today = miamiCalendarDate(now);
  for (let add = 1; add <= 14; add += 1) {
    const date = addCalendarDays(today, add);
    const weekday = weekdayInZone(date);
    if (weekday === 5 || weekday === 6) return date;
  }
  throw new Error("Could not find a Friday/Saturday.");
}

/**
 * Fallback clock when a customer has not chosen a time yet.
 * Dinner 7:00 PM, nightclub 11:00 PM, yacht noon then 4:00 PM.
 */
export function categoryDefaultSlot(slug: AgreedSlug, now = new Date()): BookingSlot {
  if (slug === "yacht") {
    const today = miamiCalendarDate(now);
    for (let add = 0; add <= 21; add += 1) {
      const date = addCalendarDays(today, add);
      for (const [hour, minute, label] of [
        [12, 0, "12:00 PM"],
        [16, 0, "4:00 PM"],
      ] as const) {
        const slot = slotAt(date, hour, minute, label);
        if (new Date(slot.startsAt).getTime() <= now.getTime() + 60 * 60 * 1000) continue;
        return slot;
      }
    }
    throw new Error("Could not find a yacht departure.");
  }
  const date = nextFriSat(now);
  if (slug === "dinner") return slotAt(date, 19, 0, "7:00 PM");
  return slotAt(date, 23, 0, "11:00 PM");
}

function slotFromOperatingHours(hours: OperatingHours, now: Date): BookingSlot | null {
  const today = miamiCalendarDate(now);
  for (let add = 0; add <= 21; add += 1) {
    const date = addCalendarDays(today, add);
    const key = WEEKDAY_BY_INDEX[weekdayInZone(date)];
    const window = key ? hours[key] : undefined;
    if (!window) continue;
    const [hour, minute] = window.open.split(":").map(Number);
    const slot = slotAt(date, hour, minute, clock12(window.open));
    if (new Date(slot.startsAt).getTime() <= now.getTime() + 60 * 60 * 1000) continue;
    return slot;
  }
  return null;
}

/** Saved operating hours when they still open a bookable time; otherwise the category default. Yacht departures stay noon and 4:00 PM. */
export function resolveVenueSlot(slug: AgreedSlug, hours: unknown, now = new Date()): BookingSlot {
  if (slug === "yacht") return categoryDefaultSlot(slug, now);
  const saved = slotFromOperatingHours(normalizeOperatingHours(hours), now);
  if (saved) return saved;
  return categoryDefaultSlot(slug, now);
}
