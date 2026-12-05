import { MIAMI_TIMEZONE } from "@/lib/events/types";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(utcMs)).map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - utcMs;
}

/**
 * Convert a Miami wall-clock time to UTC, honoring America/New_York DST.
 * Accepts either `wallTimeInZoneToUtc(date, hour, minute)` or `wallTimeInZoneToUtc(date, "HH:MM")`.
 * Invalid input returns null so callers do not call `.toISOString()` on a failed conversion.
 */
export function wallTimeInZoneToUtc(localDate: string, hour: number, minute: number, timeZone?: string): Date;
export function wallTimeInZoneToUtc(localDate: string, time: string, timeZone?: string): Date | null;
export function wallTimeInZoneToUtc(
  localDate: string,
  timeOrHour: string | number,
  minuteOrZone?: number | string,
  zoneArg?: string,
): Date | null {
  let hour: number;
  let minute: number;
  let timeZone: string = MIAMI_TIMEZONE;
  if (typeof timeOrHour === "string") {
    const match = String(timeOrHour).match(/^(\d{1,2}):(\d{2})/);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate) || !match) return null;
    hour = Number(match[1]);
    minute = Number(match[2]);
    if (typeof minuteOrZone === "string" && minuteOrZone) timeZone = minuteOrZone;
  } else {
    hour = timeOrHour;
    minute = typeof minuteOrZone === "number" ? minuteOrZone : 0;
    if (typeof zoneArg === "string" && zoneArg) timeZone = zoneArg;
    else if (typeof minuteOrZone === "string" && minuteOrZone) timeZone = minuteOrZone;
  }
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return null;
  const iso = `${localDate}T${pad(hour)}:${pad(minute)}:00`;
  const asUtc = Date.parse(`${iso}Z`);
  if (!Number.isFinite(asUtc)) return null;
  const firstOffset = getTimeZoneOffsetMs(asUtc, timeZone);
  let utcMs = asUtc - firstOffset;
  const secondOffset = getTimeZoneOffsetMs(utcMs, timeZone);
  if (secondOffset !== firstOffset) {
    utcMs = asUtc - secondOffset;
  }
  if (!Number.isFinite(utcMs)) return null;
  return new Date(utcMs);
}

export function formatInTimeZone(
  date: Date,
  timeZone = MIAMI_TIMEZONE,
): { date: string; hour: number; minute: number; timeText: string } {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  const mer = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour,
    minute,
    timeText: `${hour12}:${pad(minute)} ${mer}`,
  };
}

export function miamiCalendarDate(now = new Date(), timeZone = MIAMI_TIMEZONE): string {
  return formatInTimeZone(now, timeZone).date;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/** True only when month and day exist on that calendar year (rejects Sep 31 and Feb 30). */
export function isRealCalendarDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function miamiYear(now = new Date(), timeZone = MIAMI_TIMEZONE): number {
  return Number(miamiCalendarDate(now, timeZone).slice(0, 4));
}

/**
 * Normalize pg DATE / Date / ISO text, or a weekday date such as "Sat Sep 12", to YYYY-MM-DD.
 * A year in the string wins. Otherwise `year` is the Miami year of the sync.
 * Impossible dates throw so the caller can skip that row without aborting the import.
 */
export function toIsoDate(value: unknown, year?: number): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const iso = value.toISOString().slice(0, 10);
    if (!isRealCalendarDate(iso)) throw new Error(`invalid input syntax for type date: "${iso}"`);
    return iso;
  }
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const iso = raw.slice(0, 10);
    if (!isRealCalendarDate(iso)) throw new Error(`invalid input syntax for type date: "${raw}"`);
    return iso;
  }
  const weekday = raw.match(
    /^(?:(?:sun|mon|tue|wed|thu|fri|sat)\w*[.,]?\s+)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:[, ]+(\d{4}))?$/i,
  );
  if (weekday) {
    const month = MONTH_INDEX[weekday[1].slice(0, 3).toLowerCase()];
    const day = Number(weekday[2]);
    const resolvedYear = weekday[3] ? Number(weekday[3]) : year ?? miamiYear();
    if (!month || !Number.isInteger(day) || !Number.isInteger(resolvedYear)) {
      throw new Error(`invalid input syntax for type date: "${raw}"`);
    }
    const iso = `${resolvedYear}-${pad(month)}-${pad(day)}`;
    if (!isRealCalendarDate(iso)) throw new Error(`invalid input syntax for type date: "${raw}"`);
    return iso;
  }
  const parsed = Date.parse(raw);
  if (!Number.isNaN(parsed)) {
    const iso = new Date(parsed).toISOString().slice(0, 10);
    if (isRealCalendarDate(iso)) return iso;
  }
  throw new Error(`invalid input syntax for type date: "${raw}"`);
}

/** Plain sentence for a row the import skipped. Technical text stays separate. */
export function importFailureMessage(name: string, rawDate: string, technical: string): string {
  const label = name.trim() || "This event";
  if (/invalid input syntax for type date|not a real date/i.test(technical)) {
    const shown = rawDate.trim() || "blank";
    return `${label} was not imported because "${shown}" is not a real date. The rest of this import continued.`;
  }
  return `${label} was not imported. The rest of this import continued.`;
}

export function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

export function weekdayInZone(isoDate: string, timeZone = MIAMI_TIMEZONE): number {
  const noon = wallTimeInZoneToUtc(isoDate, 12, 0, timeZone);
  if (!noon) return -1;
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(noon);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);
}

/** Friday–Sunday of the current or upcoming weekend in the event timezone. */
export function weekendRange(
  now = new Date(),
  timeZone = MIAMI_TIMEZONE,
): { start: string; end: string } {
  const today = miamiCalendarDate(now, timeZone);
  const weekday = weekdayInZone(today, timeZone);
  const daysToFriday = weekday === 0 ? -2 : weekday === 6 ? -1 : 5 - weekday;
  const friday = addCalendarDays(today, daysToFriday);
  return { start: friday, end: addCalendarDays(friday, 2) };
}

export function parseClock(raw: string): { hour: number; minute: number; text: string } {
  const text = raw.trim();
  const match = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return { hour: 23, minute: 0, text: text || "11:00 PM" };
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const mer = match[3]?.toUpperCase();
  if (mer === "PM" && hour < 12) hour += 12;
  if (mer === "AM" && hour === 12) hour = 0;
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const displayMer = hour >= 12 ? "PM" : "AM";
  return {
    hour,
    minute,
    text: mer || text.toLowerCase().includes("am") || text.toLowerCase().includes("pm")
      ? `${hour12}:${pad(minute)} ${displayMer}`
      : text,
  };
}
