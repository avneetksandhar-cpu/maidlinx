"use client";

import { fixedPartySize } from "@/lib/catalog/party-size";
import { easternInputToIso, isoToEasternInput } from "@/lib/events/phase2";
import { FormEvent, useEffect, useState } from "react";

type EventHit = {
  id: string;
  name: string;
  starts_at: string;
  venue_name: string | null;
  experience_category: string | null;
  photo_url?: string | null;
};

type CustomerHit = { id: string; displayName?: string | null; name?: string | null; email?: string | null; photoUrl?: string | null };

const FIELD =
  "h-11 w-full min-w-0 max-w-full rounded-xl border border-white/15 bg-[#05070b] px-3 text-[16px] text-white outline-none placeholder:text-white/30 focus:border-[#3EC6FF]/70";

function miami(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function AddBookingModal({ onClose, onCreated }: { onClose: () => void; onCreated: (requestId: string) => void }) {
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [customers, setCustomers] = useState<CustomerHit[]>([]);
  const [eventQuery, setEventQuery] = useState("");
  const [events, setEvents] = useState<EventHit[]>([]);
  const [eventId, setEventId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [groupSize, setGroupSize] = useState("1");
  const selectedEvent = events.find((item) => item.id === eventId) ?? null;
  const lockedGuests = fixedPartySize(selectedEvent?.experience_category);

  useEffect(() => {
    if (lockedGuests === 1) setGroupSize("1");
  }, [lockedGuests]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const needle = customerEmail.trim();
      if (needle.length < 2 || customerId) {
        setCustomers([]);
        return;
      }
      void fetch(`/api/operator/users?q=${encodeURIComponent(needle)}&pageSize=6`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : { users: [] }))
        .then((payload: { users?: CustomerHit[] }) => setCustomers(payload.users ?? []))
        .catch(() => setCustomers([]));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [customerEmail, customerId]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void fetch(`/api/operator/bookings?eventSearch=${encodeURIComponent(eventQuery)}`)
        .then((response) => (response.ok ? response.json() : { events: [] }))
        .then((payload: { events?: EventHit[] }) => setEvents(payload.events ?? []))
        .catch(() => setEvents([]));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [eventQuery]);

  function chooseEvent(hit: EventHit) {
    setEventId(hit.id);
    setEventQuery(`${hit.name}${hit.venue_name ? ` · ${hit.venue_name}` : ""}`);
    const eastern = isoToEasternInput(hit.starts_at);
    if (eastern.includes("T")) {
      setDate(eastern.slice(0, 10));
      setTime(eastern.slice(11, 16));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setDone("");
    if (!eventId) {
      setError("Pick an event or venue from the list.");
      return;
    }
    let startIso: string | undefined;
    if (date || time) {
      if (!date || !time) {
        setError("Add both the Miami date and time.");
        return;
      }
      const iso = easternInputToIso(`${date}T${time}`);
      if (!iso) {
        setError("That Miami date and time are not valid.");
        return;
      }
      startIso = iso;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/operator/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          customerEmail: customerId ? undefined : customerEmail.trim(),
          customerId: customerId || undefined,
          eventId,
          startsAt: startIso,
          groupSize: Number(groupSize),
          paymentState: "pending",
        }),
      });
      const payload = (await response.json()) as { error?: string; requestId?: string; totalCents?: number; paymentState?: string; status?: string };
      if (!response.ok || !payload.requestId) {
        setError(payload.error ?? "That booking could not be created.");
        return;
      }
      const total = payload.totalCents
        ? (payload.totalCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
        : "";
      const state =
        payload.paymentState === "received_outside" || payload.status === "awaiting_wingman_assignment"
          ? "Awaiting confirmation."
          : "Awaiting payment. No card was charged.";
      setDone(total ? `Booking saved. Amount ${total}. ${state}` : `Booking saved. ${state}`);
      onCreated(payload.requestId);
    } catch {
      setError("That booking could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/70 sm:items-start sm:p-8" role="dialog" aria-modal="true" aria-label="Add booking">
      <form onSubmit={(event) => void submit(event)} className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-[#7EC8FF]/30 bg-[#082E58] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-white sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold">Add booking</h2>
            <p className="mt-1 text-[13px] leading-5 text-white/50">
              The amount comes from the saved listing price. This does not charge a card. Times are Miami (America/New_York).
            </p>
          </div>
          <button type="button" onClick={onClose} className="h-11 shrink-0 px-2 text-[14px] text-white/70">
            Close
          </button>
        </div>

        <label className="mt-4 block text-[12px] font-medium text-white/60">
          Customer
          <input
            value={customerEmail}
            onChange={(event) => {
              setCustomerEmail(event.target.value);
              setCustomerId("");
            }}
            type="email"
            required
            placeholder="customer@email.com"
            className={`${FIELD} mt-1`}
          />
        </label>
        {customers.length > 0 ? (
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
            {customers.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerId(person.id);
                    setCustomerEmail(person.email || person.name || "");
                    setCustomers([]);
                  }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-[#7EC8FF]/20 px-2 py-1 text-left"
                >
                  <span className="h-10 w-10 overflow-hidden rounded-full bg-[#123A62]">
                    {person.photoUrl ? <img src={person.photoUrl} alt="" className="h-full w-full object-cover" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium">{person.name || person.displayName || "Customer"}</span>
                    <span className="block truncate text-[12px] text-white/45">{person.email}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <label className="mt-3 block text-[12px] font-medium text-white/60">
          Event or venue
          <input
            value={eventQuery}
            onChange={(event) => {
              setEventQuery(event.target.value);
              setEventId("");
            }}
            placeholder="Search event or venue"
            className={`${FIELD} mt-1`}
          />
        </label>
        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
          {events.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => chooseEvent(hit)}
                className={`flex min-h-11 w-full items-center gap-2 rounded-lg border px-2 py-1 text-left text-[13px] ${eventId === hit.id ? "border-[#3EC6FF]/70 bg-[#1A56F0]/20" : "border-[#7EC8FF]/20 bg-white/[0.03]"}`}
              >
                <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#123A62]">
                  {hit.photo_url ? <img src={hit.photo_url} alt="" className="h-full w-full object-cover" /> : null}
                </span>
                <span className="font-medium">{hit.name}</span>
                <span className="text-white/45">
                  {" "}
                  · {hit.venue_name ?? "Venue"} · {miami(hit.starts_at)}
                </span>
              </button>
            </li>
          ))}
          {events.length === 0 ? <li className="text-[12px] text-white/35">No upcoming events match.</li> : null}
        </ul>

        <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block min-w-0 text-[12px] font-medium text-white/60">
            Date
            <input value={date} onChange={(event) => setDate(event.target.value)} type="date" className={`${FIELD} mt-1`} />
          </label>
          <label className="block min-w-0 text-[12px] font-medium text-white/60">
            Time
            <input value={time} onChange={(event) => setTime(event.target.value)} type="time" className={`${FIELD} mt-1`} />
          </label>
        </div>

        <label className="mt-3 block text-[12px] font-medium text-white/60">
          Guest count
          {lockedGuests === 1 ? (
            <p className={`${FIELD} mt-1 flex items-center`}>1 guest. Nightclub and yacht bookings are exactly 1 guest.</p>
          ) : (
            <select value={groupSize} onChange={(event) => setGroupSize(event.target.value)} className={`${FIELD} mt-1`}>
              <option value="1">1 guest</option>
              <option value="2">2 guests</option>
            </select>
          )}
        </label>

        {error ? <p className="mt-3 rounded-lg border border-[#C46B86]/40 bg-[#C46B86]/15 px-3 py-2 text-sm text-[#F3B4C4]">{error}</p> : null}
        {done ? <p className="mt-3 rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-2 text-sm text-emerald-100">{done}</p> : null}

        <div className="mt-4 flex flex-col gap-2">
          <button type="submit" disabled={busy || Boolean(done)} className="h-12 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[16px] font-semibold text-white disabled:opacity-50">
            {busy ? "Saving…" : "Save booking"}
          </button>
          <button type="button" onClick={onClose} className="h-11 rounded-xl border border-white/15 text-[14px] text-white/70">
            {done ? "Done" : "Cancel"}
          </button>
        </div>
      </form>
    </div>
  );
}
