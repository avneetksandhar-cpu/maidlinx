"use client";

import { DoorRoster } from "@/features/admin/DoorRoster";
import { isoDateOnly, miamiDay } from "@/features/admin/mobile-event-format";
import { Calendar, ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type EventRow = {
  id: string;
  name?: string;
  venue_name?: string;
  starts_at?: string;
  local_date?: string;
  local_time_text?: string;
  hidden_at?: string | null;
  discovery_status?: string;
};

async function loadEvents(): Promise<EventRow[]> {
  const response = await fetch("/api/operator/events", { cache: "no-store" });
  const payload = (await response.json().catch(() => ({}))) as { error?: string; events?: EventRow[] };
  if (!response.ok || payload.error) throw new Error(payload.error || "Events could not load.");
  return payload.events ?? [];
}

function eventDate(event: EventRow): string {
  const local = isoDateOnly(event.local_date);
  if (local) return local;
  if (!event.starts_at) return "";
  const date = new Date(event.starts_at);
  if (Number.isNaN(date.getTime())) return "";
  return miamiDay(date);
}

function dateLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function eventClock(event: EventRow): string {
  if (event.starts_at) {
    const date = new Date(event.starts_at);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    }
  }
  return String(event.local_time_text ?? "").trim();
}

function pickDate(dates: string[], today: string, preferred: string): string {
  if (preferred && dates.includes(preferred)) return preferred;
  if (dates.includes(today)) return today;
  const future = dates.find((day) => day >= today);
  return future || dates[dates.length - 1] || "";
}

export function PhoneDoorHub() {
  const params = useSearchParams();
  const requested = params.get("event") ?? "";
  const [data, setData] = useState<EventRow[] | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(requested);
  const [date, setDate] = useState("");
  const [eventsOpen, setEventsOpen] = useState(false);
  const today = miamiDay(new Date());

  useEffect(() => {
    let cancelled = false;
    void loadEvents()
      .then((rows) => {
        if (!cancelled) setData(rows);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Events could not load.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const choices = useMemo(() => {
    const visible = (data ?? []).filter(
      (event) => !event.hidden_at && event.discovery_status !== "cancelled" && event.discovery_status !== "expired",
    );
    const requestedRow = (data ?? []).find((event) => event.id === requested);
    if (requestedRow && !visible.some((event) => event.id === requestedRow.id)) return [requestedRow, ...visible];
    return visible;
  }, [data, requested]);

  const dates = useMemo(() => {
    return [...new Set(choices.map(eventDate).filter(Boolean))].sort();
  }, [choices]);

  const requestedDay = eventDate(choices.find((event) => event.id === requested) ?? { id: "" });
  const activeDate = dates.includes(date) ? date : pickDate(dates, today, requestedDay);
  const dayEvents = choices.filter((event) => eventDate(event) === activeDate);
  const selected = dayEvents.some((event) => event.id === picked)
    ? picked
    : dayEvents.some((event) => event.id === requested)
      ? requested
      : dayEvents[0]?.id ?? "";

  return (
    <main data-door-screen className="min-h-dvh overflow-x-hidden bg-transparent px-3 py-4 text-white sm:px-6 sm:py-6">
      <div className="min-w-0 overflow-hidden rounded-[28px] border border-[#7EC8FF]/30 bg-[#0B4C86]/55 p-4 sm:p-6">
        <h1 className="text-[32px] font-bold leading-none tracking-[-0.03em] text-white">Door List</h1>
        {error ? <p className="mt-3 text-[14px] text-[#F3B4C4]">{error}</p> : null}
        {data == null && !error ? <p className="pt-6 text-[14px] text-[#B7D4EE]">Loading events…</p> : null}
        {data && choices.length === 0 ? (
          <p className="mt-6 text-[15px] text-[#B7D4EE]">No events on the door list yet. Publish one from Listings.</p>
        ) : null}
        {choices.length > 0 ? (
          <>
            <div className="mt-5 flex min-w-0 flex-col gap-3 md:flex-row">
              <label className="relative block min-w-0 md:w-[220px]">
                <span className="sr-only">Date</span>
                <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9EC4E4]" aria-hidden />
                <select
                  value={activeDate}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setEventsOpen(false);
                  }}
                  aria-label="Date"
                  className="h-12 w-full appearance-none rounded-xl border border-[#7EC8FF]/35 bg-[#082E58] pl-10 pr-9 text-[15px] font-medium text-white outline-none"
                >
                  {dates.map((day) => (
                    <option key={day} value={day}>
                      {dateLabel(day)}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9EC4E4]" aria-hidden />
              </label>
              <div className="relative min-w-0 flex-1">
                <span className="sr-only">Event</span>
                {dayEvents.map((event) => {
                  const clock = eventClock(event);
                  const title = event.venue_name || event.name || "Event";
                  const label = clock ? `${title} · ${clock}` : title;
                  if (event.id !== selected) return null;
                  return (
                    <button
                      key={event.id}
                      type="button"
                      aria-haspopup="listbox"
                      aria-expanded={eventsOpen}
                      aria-label={`Event ${label}`}
                      onClick={() => setEventsOpen((open) => !open)}
                      className="flex h-12 w-full min-w-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-4 text-left text-[15px] font-semibold text-white"
                    >
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                      {clock ? <span className="shrink-0">· {clock}</span> : null}
                      <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
                    </button>
                  );
                })}
                {eventsOpen ? (
                  <ul role="listbox" aria-label="Event" className="absolute z-20 mt-2 max-h-64 w-full overflow-auto rounded-xl border border-[#7EC8FF]/30 bg-[#082E58] py-1 text-white shadow-xl">
                    {dayEvents.map((event) => {
                      const clock = eventClock(event);
                      const title = event.venue_name || event.name || "Event";
                      return (
                        <li key={event.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={event.id === selected}
                            onClick={() => {
                              setPicked(event.id);
                              setEventsOpen(false);
                            }}
                            className="flex w-full min-w-0 items-center gap-2 px-4 py-3 text-left text-[15px] font-semibold"
                          >
                            <span className="min-w-0 flex-1 truncate">{title}</span>
                            {clock ? <span className="shrink-0 text-[#B7D4EE]">· {clock}</span> : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            </div>
            {selected ? <DoorRoster key={selected} eventId={selected} returnTo="/operator/events" bare showTitle={false} /> : null}
          </>
        ) : null}
      </div>
    </main>
  );
}
