/**
 * Official occurrence vs venue hours vs the time the customer books.
 * Source adapters call these helpers. They do not invent a show time.
 */

export type ScheduleStatus = "scheduled" | "tba" | "postponed" | "cancelled" | "rescheduled";

export type OfficialSchedule = {
  scheduleStatus: ScheduleStatus;
  timeTba: boolean;
  localTimeText: string;
  hour: number;
  minute: number;
  endKnown: boolean;
  endLocalTimeText: string | null;
  endHour: number | null;
  endMinute: number | null;
  endDate: string | null;
  cancelled: boolean;
};

function clock(raw: string | null | undefined): { hour: number; minute: number; text: string } | null {
  const match = String(raw ?? "").trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return { hour, minute, text: `${hour12}:${String(minute).padStart(2, "0")} ${suffix}` };
}

export function readTicketmasterSchedule(dates: {
  start?: { localDate?: string; localTime?: string; dateTime?: string; dateTBA?: boolean; timeTBA?: boolean };
  end?: { localDate?: string; localTime?: string; dateTime?: string };
  status?: { code?: string };
  timezone?: string;
} | null | undefined): OfficialSchedule | null {
  const localDate = dates?.start?.localDate?.trim();
  if (!localDate) return null;
  const code = String(dates?.status?.code ?? "").toLowerCase();
  const cancelled = code === "cancelled" || code === "canceled";
  const postponed = code === "postponed";
  const rescheduled = code === "rescheduled";
  const published = dates?.start?.localTime?.trim() || "";
  const timeTba = dates?.start?.timeTBA === true || dates?.start?.dateTBA === true || !published;
  const start = timeTba ? null : clock(published);
  const end = clock(dates?.end?.localTime);
  let scheduleStatus: ScheduleStatus = "scheduled";
  if (cancelled) scheduleStatus = "cancelled";
  else if (postponed) scheduleStatus = "postponed";
  else if (rescheduled) scheduleStatus = "rescheduled";
  else if (timeTba || !start) scheduleStatus = "tba";
  return {
    scheduleStatus,
    timeTba: timeTba || !start,
    localTimeText: start?.text ?? "Time TBA",
    hour: start?.hour ?? 0,
    minute: start?.minute ?? 0,
    endKnown: true,
    endLocalTimeText: end?.text ?? null,
    endHour: end?.hour ?? null,
    endMinute: end?.minute ?? null,
    endDate: dates?.end?.localDate?.trim() || (end ? localDate : null),
    cancelled,
  };
}

export function readPredictHqSchedule(raw: {
  start_local?: string;
  start?: string;
  end?: string;
  timezone?: string;
  cancelled?: boolean;
  state?: string;
}): OfficialSchedule | null {
  const local = raw.start_local || raw.start;
  if (!local) return null;
  const date = local.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const timePart = local.includes("T") ? local.slice(11, 16) : "";
  const start = clock(timePart);
  const state = String(raw.state ?? "").toLowerCase();
  const cancelled = Boolean(raw.cancelled) || state === "cancelled" || state === "canceled";
  const postponed = state === "postponed";
  const end = raw.end && raw.end.includes("T") ? clock(raw.end.slice(11, 16)) : null;
  let scheduleStatus: ScheduleStatus = "scheduled";
  if (cancelled) scheduleStatus = "cancelled";
  else if (postponed) scheduleStatus = "postponed";
  else if (!start) scheduleStatus = "tba";
  return {
    scheduleStatus,
    timeTba: !start,
    localTimeText: start?.text ?? "Time TBA",
    hour: start?.hour ?? 0,
    minute: start?.minute ?? 0,
    endKnown: "end" in raw,
    endLocalTimeText: end?.text ?? null,
    endHour: end?.hour ?? null,
    endMinute: end?.minute ?? null,
    endDate: end && raw.end ? raw.end.slice(0, 10) : null,
    cancelled,
  };
}

/** Locked event time is kept. An unlocked source change updates the same occurrence. */
export function sourceTimeWrite(input: {
  lockedFields: string[];
  previousStartsAt: string | Date | null | undefined;
  incomingStartsAt: Date;
}): { updateStart: boolean; moved: boolean } {
  const locked = input.lockedFields.some((field) => field === "startsAt" || field === "localDate" || field === "localTimeText");
  if (locked) return { updateStart: false, moved: false };
  const previous = input.previousStartsAt ? new Date(input.previousStartsAt).getTime() : Number.NaN;
  const moved = Number.isFinite(previous) && previous !== input.incomingStartsAt.getTime();
  return { updateStart: true, moved };
}

export function publicSourceName(slug: string | null | undefined): string {
  switch (slug) {
    case "ticketmaster":
      return "Ticketmaster";
    case "predicthq":
      return "PredictHQ";
    case "eventbrite":
      return "Eventbrite";
    case "admin":
      return "Wingman admin";
    case "approved_venues":
      return "Venue";
    default:
      return slug ? "Source" : "Wingman";
  }
}
