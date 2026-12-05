"use client";

import { EventDeskTools } from "@/features/admin/EventDeskTools";
import { miamiDay, miamiTimeOptions } from "@/features/admin/mobile-event-format";
import { PhoneAdminHeader } from "@/features/admin/PhoneAdminChrome";
import {
  categoryPresetTimes,
  clockLabel,
  instantKey,
  miamiDateChip,
  miamiWeekdayHeading,
  readSchedule,
  slotInstant,
  validateSchedule,
  type AvailabilitySlot,
  type EventSchedule,
} from "@/lib/events/availability";
import { draftMissingPhoto, openSeats } from "@/lib/events/phone-desk";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

export function PhoneDatesTimes({
  event,
  date,
  soldByKey = {},
  onSaved,
}: {
  event: Record<string, unknown>;
  date: string;
  soldByKey?: Record<string, number>;
  onSaved: (schedule: EventSchedule, day: string) => void;
}) {
  const initial = readSchedule(event.availability) ?? { bookingEnabled: false, slots: [] };
  const [draft, setDraft] = useState<EventSchedule>(initial);
  const [day, setDay] = useState(date || initial.slots[0]?.date || "");
  const [presetEdits, setPresetEdits] = useState<Record<string, string>>({});
  const [editingPreset, setEditingPreset] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [customTime, setCustomTime] = useState("20:00");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const times = useMemo(() => miamiTimeOptions(), []);
  const category = str(event.experience_category);
  const dates = useMemo(() => {
    const today = miamiDay(new Date());
    const [year, month, datePart] = today.split("-").map(Number);
    const upcoming = Array.from({ length: 14 }, (_, index) => {
      const next = new Date(Date.UTC(year, (month || 1) - 1, (datePart || 1) + index));
      return next.toISOString().slice(0, 10);
    });
    const saved = draft.slots.map((slot) => slot.date);
    return [...new Set([...upcoming, ...saved])].sort();
  }, [draft.slots]);
  const daySlots = draft.slots.filter((slot) => slot.date === day);
  const enabledDates = new Set(draft.slots.filter((slot) => slot.enabled).map((slot) => slot.date));
  const suggestions = categoryPresetTimes(category).map((origin) => presetEdits[`${day}T${origin}`] ?? origin);

  function toggleTime(time: string) {
    const existing = daySlots.find((slot) => slot.time === time);
    setDraft((current) => {
      if (existing?.enabled) {
        return { ...current, slots: current.slots.filter((slot) => slot.id !== existing.id) };
      }
      if (existing) {
        return {
          ...current,
          bookingEnabled: true,
          slots: current.slots.map((slot) => (slot.id === existing.id ? { ...slot, enabled: true } : slot)),
        };
      }
      const slot: AvailabilitySlot = {
        id: crypto.randomUUID(),
        date: day,
        time,
        capacity: 5,
        enabled: true,
      };
      return { ...current, bookingEnabled: true, slots: [...current.slots, slot] };
    });
  }

  function addCustom() {
    if (!day) return;
    if (draft.slots.some((slot) => slot.date === day && slot.time === customTime)) {
      toggleTime(customTime);
      setAdding(false);
      return;
    }
    setDraft((current) => ({
      ...current,
      bookingEnabled: true,
      slots: [...current.slots, { id: crypto.randomUUID(), date: day, time: customTime, capacity: 5, enabled: true }],
    }));
    setAdding(false);
  }

  async function save() {
    if (!day) {
      setError("Tap a date first.");
      return;
    }
    const valid = validateSchedule(draft);
    if (!valid.ok) {
      setError(valid.error);
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_availability",
          eventId: str(event.id),
          availability: valid.value,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; availability?: unknown };
      if (!response.ok || payload.error) throw new Error(payload.error || "Could not save availability.");
      const saved = readSchedule(payload.availability) ?? valid.value;
      setDraft(saved);
      onSaved(saved, day);
      setMessage("Dates and times saved. This event stays unpublished.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save availability.");
    } finally {
      setBusy(false);
    }
  }

  const extra = daySlots.filter((slot) => slot.enabled && !suggestions.includes(slot.time));
  const dayName = day ? miamiWeekdayHeading(day).split(",")[0] : "this day";
  const photo = str(event.image_url).startsWith("http") ? str(event.image_url) : "";

  return (
    <div className="mx-auto w-full max-w-[430px] overflow-x-hidden bg-[#070b16] pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
      <PhoneAdminHeader backHref="/admin/events" />
      <div className="px-4 pt-4">
        <div className="flex items-center gap-3">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/5 text-[10px] text-white/35">Photo</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-[20px] font-semibold">{str(event.name) || "Event"}</p>
            <button type="button" onClick={() => router.push(`/admin/events/${str(event.id)}?step=details`)} className="mt-0.5 text-[14px] text-white/60">
              Edit event
            </button>
          </div>
        </div>

        <h2 className="mt-5 text-[22px] font-semibold">Dates & times</h2>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {dates.map((iso) => {
            const chip = miamiDateChip(iso);
            const selected = iso === day;
            const available = enabledDates.has(iso);
            return (
              <button
                key={iso}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setDay(iso);
                  const params = new URLSearchParams(window.location.search);
                  params.set("date", iso);
                  params.set("step", "times");
                  router.replace(`/admin/events/${str(event.id)}?${params.toString()}`);
                }}
                className={`min-h-14 min-w-[84px] shrink-0 rounded-2xl border px-3 py-2 text-center ${
                  selected ? "border-[#FF2D78] bg-[#FF2D78] text-white" : available ? "border-[#2563eb]/50 bg-[#2563eb]/20 text-white" : "border-white/15 bg-[#0c1424] text-white/75"
                }`}
              >
                <span className="block text-[12px]">{chip.weekday}</span>
                <span className="block text-[14px] font-semibold">{chip.monthDay}</span>
              </button>
            );
          })}
        </div>

        <h3 className="mt-5 text-[28px] font-semibold leading-8">{day ? miamiWeekdayHeading(day) : "Tap a date"}</h3>
        <div className="mt-3 space-y-2">
          {suggestions.map((time, index) => {
            const origin = categoryPresetTimes(category)[index];
            const on = daySlots.some((slot) => slot.time === time && slot.enabled);
            return (
              <div key={origin}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleTime(time)}
                  className="flex h-14 w-full items-center gap-3 rounded-2xl border border-white/15 bg-[#0c1424] px-4 text-left text-[18px] font-semibold"
                >
                  <span className={`flex h-6 w-6 items-center justify-center rounded-md border text-[14px] ${on ? "border-[#FF2D78] bg-[#FF2D78] text-white" : "border-white/30"}`} aria-hidden>
                    {on ? "✓" : ""}
                  </span>
                  {clockLabel(time)}
                </button>
                {category === "nightclub" ? (
                  <button type="button" className="mt-1 px-1 text-[12px] text-white/45" onClick={() => setEditingPreset((current) => (current === origin ? null : origin))}>
                    Change 12:45 AM preset
                  </button>
                ) : null}
                {editingPreset === origin ? (
                  <select
                    aria-label={`Edit ${clockLabel(origin)}`}
                    className="mt-1 h-11 w-full rounded-xl border border-white/15 bg-[#0c1424] px-3 text-[16px]"
                    value={time}
                    onChange={(change) => setPresetEdits((current) => ({ ...current, [`${day}T${origin}`]: change.target.value }))}
                  >
                    {times.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                ) : null}
              </div>
            );
          })}
          {extra.map((slot) => (
            <button
              key={slot.id}
              type="button"
              aria-pressed
              onClick={() => toggleTime(slot.time)}
              className="flex h-14 w-full items-center gap-3 rounded-2xl border border-[#FF2D78] bg-[#0c1424] px-4 text-left text-[18px] font-semibold"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[#FF2D78] bg-[#FF2D78] text-[14px] text-white" aria-hidden>✓</span>
              {clockLabel(slot.time)}
            </button>
          ))}
        </div>

        {adding ? (
          <div className="mt-3 flex gap-2">
            <select aria-label="Another time" className="h-12 min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0c1424] px-3 text-[16px]" value={customTime} onChange={(change) => setCustomTime(change.target.value)}>
              {times.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <button type="button" onClick={addCustom} className="h-12 shrink-0 rounded-xl bg-white px-4 text-[15px] font-semibold text-black">Add</button>
          </div>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl border border-white/20 text-[16px] font-semibold">
            + Add another time
          </button>
        )}

        <div className="mt-4 space-y-2" data-open-seats>
          {daySlots.filter((slot) => slot.enabled).length === 0 ? (
            <p className="text-[13px] text-white/45">Select a time to see open seats.</p>
          ) : (
            daySlots
              .filter((slot) => slot.enabled)
              .map((slot) => {
                const seats = openSeats(slot.capacity, soldByKey[instantKey(slotInstant(slot))] ?? 0);
                return (
                  <p key={slot.id} className="rounded-xl border border-white/10 bg-[#0c1424] px-3 py-2 text-[13px]">
                    {clockLabel(slot.time)} · Capacity {seats.capacity} · Booked {seats.booked} · Remaining {seats.remaining}
                  </p>
                );
              })
          )}
        </div>

        {error ? <p className="mt-3 text-[13px] text-rose-200">{error}</p> : null}
        {message ? <p className="mt-3 text-[13px] text-emerald-200">{message}</p> : null}
        <button type="button" disabled={busy || !day} onClick={() => void save()} className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-[#2563eb] text-[16px] font-semibold disabled:opacity-50">
          {busy ? "Saving…" : `Save times for ${dayName}`}
        </button>
        <button
          type="button"
          onClick={() => router.push(`/experience/${str(event.id)}/when`)}
          className="mt-2 flex h-12 w-full items-center justify-center rounded-xl border border-white/20 text-[16px] font-semibold"
        >
          Preview as customer
        </button>
        <Link
          href={`/admin/events/${str(event.id)}/door?date=${encodeURIComponent(day)}`}
          className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-[#2563eb] text-[16px] font-semibold"
        >
          Door list
        </Link>
        <div className="mt-4">
          <EventDeskTools
            eventId={str(event.id)}
            missingPhoto={draftMissingPhoto(event) && !str(event.image_url).trim()}
            variant="actions"
            returnTo={`/admin/events/${str(event.id)}?step=times&date=${day}`}
            onDuplicated={(id) => router.push(`/admin/events/${id}?notice=next-week`)}
          />
        </div>
      </div>
    </div>
  );
}
