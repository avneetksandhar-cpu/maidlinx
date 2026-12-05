/**
 * Venue hours math. Miami wall times. Google periods stay structured.
 * A missing schedule is "Hours unconfirmed" and never a fake open window.
 */

export const MIAMI_TZ = "America/New_York";

export type HoursPeriod = {
  openDay: number;
  openTime: string;
  openDate: string | null;
  closeDay: number | null;
  closeTime: string | null;
  closeDate: string | null;
};

export type HoursKind = "current" | "usual" | "closed" | "always" | "unconfirmed";

export type HoursDescription = {
  kind: HoursKind;
  label: string;
  /** True when the label is date-specific rather than the weekly pattern. */
  dateSpecific: boolean;
};

export type GooglePoint = {
  day?: number;
  hour?: number;
  minute?: number;
  date?: { year?: number; month?: number; day?: number };
};

export type GooglePeriod = { open?: GooglePoint; close?: GooglePoint };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function clockLabel(time: string): string {
  const match = String(time ?? "").match(TIME_RE);
  if (!match) return time;
  const hour24 = Number(match[1]);
  const minute = match[2];
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return minute === "00" ? `${hour12}:00 ${suffix}` : `${hour12}:${minute} ${suffix}`;
}

export function weekdayName(index: number): string {
  return WEEKDAYS[((index % 7) + 7) % 7] ?? "Day";
}

export function weekdayIndex(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return 0;
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

function pointDate(point: GooglePoint | undefined): string | null {
  const year = point?.date?.year;
  const month = point?.date?.month;
  const day = point?.date?.day;
  if (!year || !month || !day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function pointTime(point: GooglePoint | undefined): string | null {
  if (point?.hour == null || point.minute == null) return null;
  if (point.hour < 0 || point.hour > 23 || point.minute < 0 || point.minute > 59) return null;
  return `${String(point.hour).padStart(2, "0")}:${String(point.minute).padStart(2, "0")}`;
}

export function periodsFromGoogle(periods: GooglePeriod[] | null | undefined): HoursPeriod[] {
  if (!Array.isArray(periods)) return [];
  const out: HoursPeriod[] = [];
  for (const period of periods) {
    const openTime = pointTime(period.open);
    if (period.open?.day == null || !openTime) continue;
    const closeTime = pointTime(period.close);
    out.push({
      openDay: period.open.day,
      openTime,
      openDate: pointDate(period.open),
      closeDay: period.close?.day ?? null,
      closeTime,
      closeDate: pointDate(period.close),
    });
  }
  return out;
}

/** Existing venues.operating_hours map. A close at or before open runs into the next calendar day. */
export function periodsFromWeeklyMap(hours: unknown): HoursPeriod[] {
  if (!hours || typeof hours !== "object" || Array.isArray(hours)) return [];
  const keys: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const out: HoursPeriod[] = [];
  for (const [key, day] of Object.entries(keys)) {
    const value = (hours as Record<string, unknown>)[key];
    if (!value || typeof value !== "object") continue;
    const open = String((value as { open?: unknown }).open ?? "");
    const close = String((value as { close?: unknown }).close ?? "");
    if (!TIME_RE.test(open) || !TIME_RE.test(close)) continue;
    const overnight = close <= open && close !== "00:00";
    const closeDay = overnight ? (day + 1) % 7 : day;
    const allDay = open === "00:00" && (close === "00:00" || close === "23:59");
    out.push({
      openDay: day,
      openTime: open,
      openDate: null,
      closeDay: allDay ? null : closeDay,
      closeTime: allDay ? null : close,
      closeDate: null,
    });
  }
  return out;
}

function minutes(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function formatSpan(period: HoursPeriod, openDate: string): string {
  const closeDay = period.closeDay ?? period.openDay;
  const closeDate = period.closeDate ?? (closeDay === period.openDay ? openDate : addDays(openDate, closeDay === (period.openDay + 1) % 7 || closeDay < period.openDay ? (closeDay - period.openDay + 7) % 7 : 0));
  const openLabel = `${weekdayName(period.openDay)} ${clockLabel(period.openTime)}`;
  if (!period.closeTime) return `${weekdayName(period.openDay)} · Open 24 hours`;
  const closeName = weekdayName(closeDay);
  const sameCalendar =
    period.openDay === closeDay && (period.openDate == null || period.openDate === (period.closeDate ?? period.openDate));
  if (sameCalendar && minutes(period.closeTime) > minutes(period.openTime)) {
    return `${openLabel} – ${clockLabel(period.closeTime)}`;
  }
  const closeText = `${closeName} ${clockLabel(period.closeTime)}`;
  if (closeDate && closeDate !== openDate) return `${openLabel} – ${closeText}`;
  return `${openLabel} – ${closeText}`;
}

function periodTouchesDate(period: HoursPeriod, date: string): { openDate: string } | null {
  if (period.openDate) {
    const closeDate = period.closeDate ?? period.openDate;
    if (date === period.openDate || (period.closeDate && date === period.closeDate) || (date > period.openDate && date <= closeDate)) {
      return { openDate: period.openDate };
    }
    return null;
  }
  const day = weekdayIndex(date);
  if (day === period.openDay) return { openDate: date };
  if (period.closeTime && period.closeDay != null && period.closeDay !== period.openDay && day === period.closeDay) {
    const back = (period.openDay - day + 7) % 7 || 7;
    return { openDate: addDays(date, -((day - period.openDay + 7) % 7 || back)) };
  }
  return null;
}

export function periodsForDate(periods: HoursPeriod[], date: string): HoursPeriod[] {
  return periods.filter((period) => periodTouchesDate(period, date));
}

export function isOpenAt(periods: HoursPeriod[], date: string, time: string): boolean {
  if (!TIME_RE.test(time)) return false;
  const day = weekdayIndex(date);
  const at = minutes(time);
  for (const period of periods) {
    if (period.openDate && period.openDate !== date && period.closeDate !== date) {
      if (!(period.closeDate && date > period.openDate && date < period.closeDate)) continue;
    } else if (period.openDate && period.openDate !== date && period.closeDate !== date) {
      continue;
    }
    const openDay = period.openDate ? weekdayIndex(period.openDate) : period.openDay;
    const closeDay = period.closeDate ? weekdayIndex(period.closeDate) : (period.closeDay ?? period.openDay);
    const openAt = minutes(period.openTime);
    if (!period.closeTime) {
      if (day === openDay || (period.openDate && date === period.openDate)) return true;
      continue;
    }
    const closeAt = minutes(period.closeTime);
    const dated = Boolean(period.openDate);
    const startsToday = dated ? date === period.openDate : day === openDay;
    const endsToday = dated ? date === (period.closeDate ?? period.openDate) : day === closeDay;
    if (openDay === closeDay && closeAt > openAt) {
      if (startsToday && at >= openAt && at < closeAt) return true;
      continue;
    }
    if (startsToday && at >= openAt) return true;
    if (endsToday && at < closeAt && !(startsToday && openDay === closeDay)) return true;
  }
  return false;
}

export function googleCacheUsable(fetchedAt: string | null | undefined, now = new Date()): "fresh" | "stale" | "expired" | "missing" {
  if (!fetchedAt) return "missing";
  const then = new Date(fetchedAt).getTime();
  if (!Number.isFinite(then)) return "missing";
  const age = now.getTime() - then;
  const day = 24 * 60 * 60 * 1000;
  if (age < 0) return "missing";
  if (age <= day) return "fresh";
  if (age <= 30 * day) return "stale";
  return "expired";
}

function currentWindow(periods: HoursPeriod[]): { start: string; end: string } | null {
  const dates = periods.flatMap((period) => [period.openDate, period.closeDate].filter((value): value is string => Boolean(value)));
  if (dates.length === 0) return null;
  const sorted = [...dates].sort();
  return { start: sorted[0], end: sorted[sorted.length - 1] };
}

export function describeHours(input: {
  regular: HoursPeriod[];
  current: HoursPeriod[];
  date: string;
  businessStatus?: string | null;
}): HoursDescription {
  const status = String(input.businessStatus ?? "").toUpperCase();
  if (status === "CLOSED_PERMANENTLY") {
    return { kind: "closed", label: "Closed", dateSpecific: true };
  }
  if (status === "CLOSED_TEMPORARILY") {
    return { kind: "closed", label: "Temporarily closed", dateSpecific: true };
  }
  if (input.regular.length === 0 && input.current.length === 0) {
    return { kind: "unconfirmed", label: "Hours unconfirmed", dateSpecific: false };
  }
  const window = currentWindow(input.current);
  const inWindow = Boolean(window && input.date >= window.start && input.date <= window.end);
  if (inWindow) {
    const covering = periodsForDate(input.current, input.date);
    if (covering.length === 0) return { kind: "closed", label: "Closed", dateSpecific: true };
    if (covering.every((period) => !period.closeTime)) {
      return { kind: "always", label: "Open 24 hours", dateSpecific: true };
    }
    return {
      kind: "current",
      label: covering.map((period) => formatSpan(period, period.openDate ?? input.date)).join(" · "),
      dateSpecific: true,
    };
  }
  const weekly = periodsForDate(input.regular, input.date);
  if (input.regular.length === 0) {
    return { kind: "unconfirmed", label: "Hours unconfirmed", dateSpecific: false };
  }
  if (weekly.length === 0) return { kind: "closed", label: "Closed", dateSpecific: false };
  if (weekly.every((period) => !period.closeTime)) {
    return { kind: "usual", label: "Usual hours · Open 24 hours", dateSpecific: false };
  }
  return {
    kind: "usual",
    label: `Usual hours · ${weekly.map((period) => formatSpan(period, input.date)).join(" · ")}`,
    dateSpecific: false,
  };
}

/** Close time of the period that contains this instant, when the venue published one. */
export function closePhrase(periods: HoursPeriod[], date: string, time: string): string | null {
  if (!isOpenAt(periods, date, time)) {
    const covering = periodsForDate(periods, date).find((period) => period.closeTime);
    if (!covering?.closeTime) return null;
  }
  for (const period of periodsForDate(periods, date)) {
    if (!period.closeTime || period.closeDay == null) continue;
    const closeName = weekdayName(period.closeDay);
    if (period.closeDay !== period.openDay) return `Venue closes ${closeName} at ${clockLabel(period.closeTime)}`;
    return `Venue closes at ${clockLabel(period.closeTime)}`;
  }
  return null;
}

export function adminHoursLine(source: string, description: HoursDescription): string {
  return `Venue hours · ${source} · ${description.label.replace(/^Usual hours · /, "")}`;
}
