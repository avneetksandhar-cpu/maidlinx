import { formatInTimeZone, miamiCalendarDate } from "@/lib/events/timezone";

/** Calendar date in Miami, without calling noon or an after-midnight hour "Tonight". */
export function customerScheduleLabel(input: {
  date: string;
  time: string;
  openBooking: boolean;
  slug?: string | null;
  dateHeading?: string | null;
  now?: Date;
}): string {
  if (input.openBooking) {
    if (input.slug === "yacht") return "Choose a preferred departure";
    const heading = String(input.dateHeading ?? "").trim();
    return heading || "Choose your preferred date and time.";
  }
  const date = String(input.date ?? "").slice(0, 10);
  const timeLabel = clockText(input.time);
  const noon = isNoon(input.time);
  const now = input.now ?? new Date();
  const parts = formatInTimeZone(now);
  const afterMidnight = parts.hour < 5;
  const today = miamiCalendarDate(now);
  if (noon) {
    if (date === today && !afterMidnight) return "Today · noon";
    return [calendarDate(date), "noon"].filter(Boolean).join(" · ");
  }
  if (!date) return timeLabel;
  if (afterMidnight || date !== today) return [calendarDate(date), timeLabel].filter(Boolean).join(" · ");
  return ["Tonight", timeLabel].filter(Boolean).join(" · ");
}

function isNoon(time: string): boolean {
  const trimmed = time.trim();
  return /^12:00$/.test(trimmed) || /^12:00\s*PM$/i.test(trimmed) || /^12\s*PM$/i.test(trimmed);
}

function clockText(time: string): string {
  const trimmed = time.trim();
  if (!trimmed || /check source|tbd|tba/i.test(trimmed)) return "";
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return trimmed;
  const hour = Number(match[1]);
  const mer = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${match[2]} ${mer}`;
}

function calendarDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
