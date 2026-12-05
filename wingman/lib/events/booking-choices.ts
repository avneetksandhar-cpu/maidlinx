/**
 * Customer date and time choices. Computed while browsing.
 * Nothing here is inserted as a fake availability row.
 * Missing hours still return bookable preferred times.
 */

import { clockLabel, closePhrase, describeHours, isOpenAt, periodsForDate, weekdayName, type HoursPeriod } from "@/lib/places/hours";
import { addCalendarDays, miamiCalendarDate, wallTimeInZoneToUtc, weekdayInZone } from "@/lib/events/timezone";

export type VisitSlot = {
  id: string;
  date: string;
  time: string;
  timeLabel: string;
  startsAt: string;
  bookable: boolean;
};

export type BookingVisit = {
  mode: "official" | "open" | "availability";
  dateHeading: string;
  timeHeading: string;
  notice: string | null;
  venueHoursLine: string | null;
  eventLine: string | null;
  closesLine: string | null;
  attribution: string | null;
  attributionHref: string | null;
  slots: VisitSlot[];
  closedDates: string[];
  /** Hours are missing. The customer types a preferred Miami time. */
  allowCustomTime: boolean;
  hoursKnown: boolean;
};

export type HoursBook = {
  known: boolean;
  source: "google" | "venue" | "none";
  regular: HoursPeriod[];
  current: HoursPeriod[];
  businessStatus?: string | null;
  placeId?: string | null;
};

type SavedSlot = { id: string; date: string; time: string; enabled?: boolean };

const DINNER = ["19:00", "21:45"];
const YACHT = ["12:00", "16:00"];
/** Preferred night times. 12:45 AM is not one of them. */
const NIGHT_PREFERRED = ["21:00", "22:00", "23:00", "00:00", "01:00", "02:00", "03:00"];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function fromClockText(raw: string | null | undefined): string | null {
  const match = String(raw ?? "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2];
  const mer = match[3]?.toUpperCase();
  if (mer === "PM" && hour < 12) hour += 12;
  if (mer === "AM" && hour === 12) hour = 0;
  if (hour > 23) return null;
  return `${pad(hour)}:${minute}`;
}

function makeSlot(date: string, time: string, id: string): VisitSlot {
  const [hour, minute] = time.split(":").map(Number);
  const instant = wallTimeInZoneToUtc(date, hour, minute);
  const startsAt = instant ? instant.toISOString() : "";
  const clock = clockLabel(time);
  return {
    id,
    date,
    time,
    timeLabel: hour < 5 ? `${weekdayName(weekdayInZone(date))} ${clock}` : clock,
    startsAt,
    bookable: true,
  };
}

function upcoming(slots: VisitSlot[], now: Date): VisitSlot[] {
  return slots.filter((item) => new Date(item.startsAt).getTime() > now.getTime());
}

function described(book: HoursBook, date: string) {
  return describeHours({
    regular: book.regular,
    current: book.current,
    date,
    businessStatus: book.businessStatus,
  });
}

function periodsOn(book: HoursBook, date: string): HoursPeriod[] {
  const view = described(book, date);
  if (view.kind === "unconfirmed" || view.kind === "closed") return [];
  if (view.kind === "current" || view.kind === "always") return periodsForDate(book.current, date);
  return periodsForDate(book.regular, date);
}

function dateClosed(book: HoursBook | null, date: string): boolean {
  if (!book?.known) return false;
  return described(book, date).kind === "closed";
}

function hoursLine(book: HoursBook | null, date: string): { line: string | null; attribution: string | null } {
  if (!book?.known || book.source === "none") return { line: null, attribution: null };
  const view = described(book, date);
  if (view.kind === "unconfirmed") return { line: null, attribution: null };
  return { line: view.label, attribution: book.source === "google" ? "Google" : null };
}

function timesInside(book: HoursBook, date: string): string[] {
  const periods = periodsOn(book, date);
  const times: string[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    for (const minute of [0, 30]) {
      const time = `${pad(hour)}:${pad(minute)}`;
      if (time === "00:45") continue;
      if (isOpenAt(periods, date, time)) times.push(time);
    }
  }
  return times;
}

function capTimes(times: string[]): string[] {
  if (times.length <= 12) return times;
  const step = Math.ceil(times.length / 12);
  return times.filter((_, index) => index % step === 0).slice(0, 12);
}

export function isFixedListing(sourceSlug: string | null | undefined): boolean {
  return sourceSlug === "ticketmaster" || sourceSlug === "predicthq" || sourceSlug === "eventbrite";
}

function mapsHref(placeId: string | null | undefined): string | null {
  if (!placeId) return null;
  return `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(placeId)}&query=${encodeURIComponent("Miami")}`;
}

export function buildBookingVisit(input: {
  now?: Date;
  category?: string | null;
  sourceSlug?: string | null;
  timeTba?: boolean;
  scheduleStatus?: string | null;
  localDate?: string | null;
  localTimeText?: string | null;
  endsAt?: string | null;
  hours?: HoursBook | null;
  mode?: "open" | "availability";
  savedSlots?: SavedSlot[];
  horizonDays?: number;
  occurrenceId?: string | null;
  occurrences?: Array<{ id: string; date: string; time: string }>;
}): BookingVisit {
  const now = input.now ?? new Date();
  const hours = input.hours?.known ? input.hours : null;
  const hoursKnown = Boolean(hours);
  const status = String(input.scheduleStatus ?? "").toLowerCase();
  const postponed = status === "postponed";
  const category = input.category === "dinner" || input.category === "nightclub" || input.category === "yacht" ? input.category : null;
  const yacht = category === "yacht";
  const wingman = yacht
    ? "This is a Wingman booking."
    : "This is a Wingman booking, not a confirmed table, ticket, or seat.";

  if (status === "cancelled") {
    return {
      mode: "official",
      dateHeading: "Date & time",
      timeHeading: "Date & time",
      notice: `The organizer cancelled this event. Choose another date or experience. ${wingman}`,
      venueHoursLine: null,
      eventLine: "Event cancelled",
      closesLine: null,
      attribution: null,
      attributionHref: null,
      slots: [],
      closedDates: [],
      allowCustomTime: false,
      hoursKnown,
    };
  }

  const saved = (input.savedSlots ?? []).filter(
    (item) => item.enabled !== false && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && /^\d{2}:\d{2}$/.test(item.time),
  );
  if (input.mode === "availability") {
    const slots = upcoming(saved.map((item) => makeSlot(item.date, item.time, item.id)), now);
    if (slots.length === 0) {
      return {
        mode: "availability",
        dateHeading: "Choose date & time",
        timeHeading: "Times",
        notice: "Only available dates and times are shown. No slots have been released.",
        venueHoursLine: null,
        eventLine: null,
        closesLine: null,
        attribution: null,
        attributionHref: null,
        slots: [],
        closedDates: [],
        allowCustomTime: false,
        hoursKnown,
      };
    }
    const sample = slots[0]?.date ?? input.localDate ?? miamiCalendarDate(now);
    const info = yacht ? { line: null, attribution: null } : hoursLine(hours, sample);
    return {
      mode: "availability",
      dateHeading: "Choose date & time",
      timeHeading: "Times",
      notice: postponed ? `The organizer postponed this event. ${wingman}` : "Only available dates and times are shown.",
      venueHoursLine: info.line,
      eventLine: null,
      closesLine: null,
      attribution: info.attribution,
      attributionHref: info.attribution ? mapsHref(hours?.placeId) : null,
      slots,
      closedDates: [],
      allowCustomTime: false,
      hoursKnown,
    };
  }

  const occurrences = (input.occurrences ?? []).filter(
    (item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date) && /^\d{2}:\d{2}$/.test(item.time),
  );
  if (occurrences.length > 1) {
    const slots = upcoming(
      occurrences.map((item) => makeSlot(item.date, item.time, item.id)),
      now,
    );
    return {
      mode: "official",
      dateHeading: "Choose a date",
      timeHeading: "Event time",
      notice: postponed ? `The organizer postponed this event. ${wingman}` : wingman,
      venueHoursLine: null,
      eventLine: null,
      closesLine: null,
      attribution: null,
      attributionHref: null,
      slots,
      closedDates: [],
      allowCustomTime: false,
      hoursKnown,
    };
  }

  const officialTime = input.timeTba ? null : fromClockText(input.localTimeText);
  if (isFixedListing(input.sourceSlug) && input.localDate && officialTime) {
    const slots = upcoming(
      [makeSlot(input.localDate, officialTime, input.occurrenceId || "official")],
      now,
    );
    const info = yacht ? { line: null, attribution: null } : hoursLine(hours, input.localDate);
    const periods = hours && !yacht ? periodsOn(hours, input.localDate) : [];
    return {
      mode: "official",
      dateHeading: "Date & time",
      timeHeading: "Event time",
      notice: postponed ? `The organizer postponed this event. ${wingman}` : null,
      venueHoursLine: info.line,
      eventLine: `Event starts at ${clockLabel(officialTime)}`,
      closesLine: periods.length ? closePhrase(periods, input.localDate, officialTime) : null,
      attribution: info.attribution,
      attributionHref: info.attribution ? mapsHref(hours?.placeId) : null,
      slots,
      closedDates: [],
      allowCustomTime: false,
      hoursKnown,
    };
  }

  if (isFixedListing(input.sourceSlug) && input.localDate && !officialTime) {
    const preset = category === "dinner" ? DINNER : category === "yacht" ? YACHT : NIGHT_PREFERRED;
    const slots = upcoming(
      preset.map((time) => makeSlot(input.localDate as string, time, `pref-${time}`)),
      now,
    );
    const info = yacht ? { line: null, attribution: null } : hoursLine(hours, input.localDate);
    return {
      mode: "official",
      dateHeading: "Time TBA",
      timeHeading: "Preferred time",
      notice: `Time TBA. The event date stays ${input.localDate}. Choose a preferred arrival. ${wingman}`,
      venueHoursLine: info.line,
      eventLine: "Time TBA",
      closesLine: null,
      attribution: info.attribution,
      attributionHref: info.attribution ? mapsHref(hours?.placeId) : null,
      slots,
      closedDates: [],
      allowCustomTime: true,
      hoursKnown,
    };
  }

  const horizon = input.horizonDays ?? 21;
  const today = miamiCalendarDate(now);
  const dates: string[] = [];
  for (let add = 0; add <= horizon; add += 1) dates.push(addCalendarDays(today, add));
  const closedDates = hoursKnown ? dates.filter((date) => dateClosed(hours, date)) : [];
  const openDates = dates.filter((date) => !closedDates.includes(date));
  const pool = openDates.length > 0 ? openDates : [];
  let slots: VisitSlot[] = [];
  if (yacht) {
    slots = pool.flatMap((date) => YACHT.map((time) => makeSlot(date, time, `${date}T${time}`)));
  } else if (category === "dinner") {
    slots = pool.flatMap((date) => {
      const chosen = hours
        ? (() => {
            const inside = DINNER.filter((time) => isOpenAt(periodsOn(hours, date), date, time));
            return inside.length > 0 ? inside : capTimes(timesInside(hours, date));
          })()
        : DINNER;
      return chosen.map((time) => makeSlot(date, time, `${date}T${time}`));
    });
  } else if (hours && category === "nightclub") {
    slots = pool.flatMap((date) => {
      const preferred = NIGHT_PREFERRED.filter((time) => isOpenAt(periodsOn(hours, date), date, time));
      const chosen = preferred.length > 0 ? preferred : capTimes(timesInside(hours, date));
      return chosen.map((time) => makeSlot(date, time, `${date}T${time}`));
    });
  } else {
    slots = pool.flatMap((date) => NIGHT_PREFERRED.map((time) => makeSlot(date, time, `${date}T${time}`)));
  }
  slots = upcoming(slots, now).filter((slot) => slot.time !== "00:45");
  const sample = slots[0]?.date ?? pool[0] ?? today;
  const info = yacht ? { line: null, attribution: null } : hoursLine(hours, sample);
  let notice: string | null = null;
  if (closedDates.length > 0) notice = `Closed days are marked closed. ${wingman}`;
  else if (yacht) notice = `Departure times are preferences. Marina hours are not the sailing schedule. ${wingman}`;
  else if (postponed) notice = `The organizer postponed this event. ${wingman}`;
  else if (!hoursKnown) notice = wingman;
  return {
    mode: "open",
    dateHeading: !hoursKnown ? "Choose your preferred date and time." : yacht ? "Preferred date & time" : "Choose date & time",
    timeHeading: yacht ? "Preferred departure" : !hoursKnown ? "Preferred time" : "Times",
    notice,
    venueHoursLine: info.line,
    eventLine: null,
    closesLine: null,
    attribution: info.attribution,
    attributionHref: info.attribution ? mapsHref(hours?.placeId) : null,
    slots,
    closedDates,
    allowCustomTime: !hoursKnown,
    hoursKnown,
  };
}
