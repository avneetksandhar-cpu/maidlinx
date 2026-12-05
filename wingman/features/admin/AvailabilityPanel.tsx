"use client";

import { CustomerDateTime, type DateTimeModel } from "@/features/events/CustomerDateTime";
import { formatClockLabel, miamiTimeOptions } from "@/features/admin/mobile-event-format";
import { fixedPartySize } from "@/lib/catalog/party-size";
import { presentListingPrice } from "@/lib/catalog/pricing";
import {
  categoryPresetTimes,
  clockLabel,
  customerSchedule,
  instantKey,
  slotInstant,
  miamiDateChip,
  miamiWeekdayHeading,
  readSchedule,
  schedulePriceLine,
  validateSchedule,
  type AvailabilitySlot,
  type EventSchedule,
  type ScheduleSlotView,
} from "@/lib/events/availability";
import { openSeats } from "@/lib/events/phone-desk";
import { CalendarDays, Copy, Eye, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type EventRow = Record<string, unknown>;

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

function monthLabel(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function monthCells(year: number, month: number): Array<number | null> {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: Array<number | null> = Array.from({ length: first }, () => null);
  for (let day = 1; day <= count; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function isoDay(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function miamiToday(): { year: number; month: number; date: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const year = get("year");
  const month = get("month");
  const day = get("day");
  return { year, month: month - 1, date: isoDay(year, month - 1, day) };
}

function priceLine(event: EventRow): string {
  const offer = presentListingPrice({
    slug: str(event.experience_category),
    experiencePriceCents: event.experience_price_cents == null ? null : Number(event.experience_price_cents),
    priceType: event.price_type,
    maxGuests: event.max_guests == null ? 2 : Number(event.max_guests),
  });
  return schedulePriceLine({
    cents: offer.cents,
    perPerson: offer.perPerson,
    maxGuests: offer.maxGuests,
    partySize: fixedPartySize(str(event.experience_category)),
  });
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

export function AvailabilityPanel({
  event,
  events,
  soldByKey,
  guestCounts = {},
  initialDate,
  onSaved,
}: {
  event: EventRow;
  events: EventRow[];
  soldByKey: Record<string, number>;
  guestCounts?: Record<string, number>;
  initialDate?: string;
  onSaved: (schedule: EventSchedule) => void;
}) {
  const router = useRouter();
  const saved = readSchedule(event.availability) ?? { bookingEnabled: false, slots: [] };
  const [draft, setDraft] = useState<EventSchedule>(saved);
  const [savedKey, setSavedKey] = useState(JSON.stringify(saved));
  const today = miamiToday();
  const [cursor, setCursor] = useState(() => {
    const seed = initialDate || saved.slots[0]?.date || today.date;
    const [year, month] = seed.split("-").map(Number);
    return { year, month: month - 1 };
  });
  const [date, setDate] = useState(initialDate || saved.slots[0]?.date || today.date);
  const [editing, setEditing] = useState<string | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const times = useMemo(() => miamiTimeOptions(), []);
  const dirty = JSON.stringify(draft) !== savedKey;
  const daySlots = draft.slots.filter((slot) => slot.date === date);
  const datesWithSlots = new Set(draft.slots.filter((slot) => slot.enabled).map((slot) => slot.date));
  const [presetEdits, setPresetEdits] = useState<Record<string, { time: string; capacity: number }>>({});
  const category = str(event.experience_category);
  const presets = categoryPresetTimes(category)
    .filter((time) => !daySlots.some((slot) => slot.time === time))
    .map((time) => {
      const edit = presetEdits[`${date}T${time}`];
      return { origin: time, time: edit?.time ?? time, capacity: edit?.capacity ?? 5 };
    });

  function continueToNext(slot: ScheduleSlotView) {
    const params = new URLSearchParams();
    if (category) params.set("slug", category);
    params.set("startsAt", slot.startsAt);
    router.push(`/experience/${str(event.id)}/package/guests?${params.toString()}`);
  }

  function enablePreset(origin: string, time: string, capacity: number) {
    if (draft.slots.some((slot) => slot.date === date && slot.time === time)) return;
    setDraft((current) => ({
      ...current,
      bookingEnabled: true,
      slots: [...current.slots, { id: crypto.randomUUID(), date, time, capacity, enabled: true }],
    }));
    setPresetEdits((current) => {
      const next = { ...current };
      delete next[`${date}T${origin}`];
      return next;
    });
  }

  function updateSlot(id: string, patch: Partial<AvailabilitySlot>) {
    setDraft((current) => ({
      ...current,
      slots: current.slots.map((slot) => (slot.id === id ? { ...slot, ...patch } : slot)),
    }));
  }

  function addSlot() {
    const used = new Set(daySlots.map((slot) => slot.time));
    let time = "20:00";
    const candidates = [...Array.from({ length: 7 }, (_, index) => 17 + index), 0, 1].flatMap((hour) =>
      ["00", "30"].map((minute) => `${String(hour).padStart(2, "0")}:${minute}`),
    );
    time = candidates.find((candidate) => !used.has(candidate)) ?? "20:00";
    setDraft((current) => ({
      ...current,
      bookingEnabled: true,
      slots: [
        ...current.slots,
        { id: crypto.randomUUID(), date, time, capacity: 5, enabled: true },
      ],
    }));
  }

  async function persist(schedule: EventSchedule, action: "save_availability" | "clear_availability" | "apply_availability", eventIds?: string[]) {
    const valid = validateSchedule(schedule);
    if (!valid.ok) {
      setError(valid.error);
      return null;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          eventId: str(event.id),
          eventIds,
          availability: valid.value,
          bookingEnabled: valid.value.bookingEnabled,
        }),
      });
      const payload = await readJson(response);
      if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not save availability.");
      const next = readSchedule(payload.availability) ?? valid.value;
      setDraft(next);
      setSavedKey(JSON.stringify(next));
      onSaved(next);
      return next;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save availability.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  const savedSchedule = useMemo(() => readSchedule(JSON.parse(savedKey)) ?? { bookingEnabled: false, slots: [] }, [savedKey]);
  const savedOffer = customerSchedule({
    availability: savedSchedule,
    startsAt: null,
    soldByKey,
  });
  const previewModel: DateTimeModel = {
    title: str(event.name) || "Experience",
    venue: str(event.venue_name),
    place: str(event.neighborhood || event.area || event.venue_name || "Miami"),
    photo: str(event.image_url).startsWith("http") ? str(event.image_url) : null,
    priceLine: priceLine(event),
    bookingEnabled: savedOffer.bookingEnabled,
    configured: savedSchedule.slots.length > 0,
    slots: savedOffer.slots.filter((slot) => slot.date === date),
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="rounded-2xl border border-white/10 bg-[#0c1424] p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[16px] font-semibold">Availability</h3>
            <p className="mt-1 text-[12px] text-white/45">Set the exact days and time slots customers can book for this experience.</p>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-white/70">
            Enable Booking
            <button
              type="button"
              role="switch"
              aria-checked={draft.bookingEnabled}
              onClick={() => setDraft((current) => ({ ...current, bookingEnabled: !current.bookingEnabled }))}
              className={`relative h-6 w-11 rounded-full ${draft.bookingEnabled ? "bg-[#2563eb]" : "bg-white/15"}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${draft.bookingEnabled ? "left-5" : "left-0.5"}`} />
            </button>
          </label>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <div className="flex items-center justify-between">
              <p className="text-[14px] font-medium">{monthLabel(cursor.year, cursor.month)}</p>
              <div className="flex gap-1">
                <button type="button" aria-label="Previous month" className="h-8 w-8 rounded-lg border border-white/10" onClick={() => setCursor((current) => current.month === 0 ? { year: current.year - 1, month: 11 } : { year: current.year, month: current.month - 1 })}>
                  ‹
                </button>
                <button type="button" aria-label="Next month" className="h-8 w-8 rounded-lg border border-white/10" onClick={() => setCursor((current) => current.month === 11 ? { year: current.year + 1, month: 0 } : { year: current.year, month: current.month + 1 })}>
                  ›
                </button>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[11px] text-white/40">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {monthCells(cursor.year, cursor.month).map((day, index) => {
                if (!day) return <span key={`empty-${index}`} />;
                const iso = isoDay(cursor.year, cursor.month, day);
                const selected = iso === date;
                const available = datesWithSlots.has(iso);
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setDate(iso)}
                    aria-pressed={selected}
                    aria-label={`${miamiWeekdayHeading(iso)}${available ? ", available" : ", unavailable"}`}
                    className={`h-9 rounded-lg text-[13px] ${
                      selected
                        ? "bg-[#2563eb] font-semibold text-white"
                        : available
                          ? "bg-[#2563eb]/25 text-white"
                          : "bg-[#101826] text-white/45 ring-1 ring-white/15"
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-white/50">
              <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-[#2563eb]/40" /> Available</span>
              <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-[#101826] ring-1 ring-white/15" /> Unavailable</span>
              <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-[#2563eb]" /> Selected</span>
            </div>
          </div>

          <div>
            <p className="text-[16px] font-semibold">{miamiWeekdayHeading(date)}</p>
            <p className="mt-0.5 text-[12px] text-white/45">Editing this date. Slot capacity is how many people this time can hold. Guests per booking stay on Pricing & Capacity.</p>
            {presets.length > 0 ? (
              <p className="mt-1 text-[12px] text-white/45">
                Suggested Miami times for this {category || "experience"}. Change them before saving. Customers only see the times you turn on and save.
              </p>
            ) : null}
            <ul className="mt-2 space-y-2">
              {daySlots.length === 0 && presets.length === 0 ? <li className="text-[12px] text-white/40">No times on this date yet.</li> : null}
              {presets.map((preset) => (
                <li key={preset.origin} className="flex items-center gap-2 rounded-xl border border-dashed border-white/15 bg-[#090f1c] px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label={`Enable ${clockLabel(preset.time)}`}
                    checked={false}
                    onChange={() => enablePreset(preset.origin, preset.time, preset.capacity)}
                    className="h-4 w-4 accent-[#2563eb]"
                  />
                  <select
                    aria-label={`Preset time ${clockLabel(preset.origin)}`}
                    className="h-8 rounded-lg border border-white/10 bg-[#0c1424] px-2 text-[12px]"
                    value={preset.time}
                    onChange={(change) =>
                      setPresetEdits((current) => ({
                        ...current,
                        [`${date}T${preset.origin}`]: { time: change.target.value, capacity: preset.capacity },
                      }))
                    }
                  >
                    {times.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <input
                    inputMode="numeric"
                    aria-label={`Capacity for ${clockLabel(preset.time)}`}
                    className="h-8 w-16 rounded-lg border border-white/10 bg-[#0c1424] px-2 text-[12px]"
                    value={String(preset.capacity)}
                    onChange={(change) =>
                      setPresetEdits((current) => ({
                        ...current,
                        [`${date}T${preset.origin}`]: {
                          time: preset.time,
                          capacity: Number(change.target.value.replace(/\D/g, "")) || 1,
                        },
                      }))
                    }
                  />
                  <span className="text-[11px] text-white/40">Preset</span>
                </li>
              ))}
              {daySlots.map((slot) => (
                <li key={slot.id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#090f1c] px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label={`${clockLabel(slot.time)} bookable`}
                    checked={slot.enabled}
                    onChange={(change) => updateSlot(slot.id, { enabled: change.target.checked })}
                    className="h-4 w-4 accent-[#2563eb]"
                  />
                  {editing === slot.id ? (
                    <>
                      <select className="h-8 rounded-lg border border-white/10 bg-[#0c1424] px-2 text-[12px]" value={slot.time} onChange={(change) => updateSlot(slot.id, { time: change.target.value })}>
                        {times.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                      <input
                        inputMode="numeric"
                        aria-label="Capacity"
                        className="h-8 w-16 rounded-lg border border-white/10 bg-[#0c1424] px-2 text-[12px]"
                        value={String(slot.capacity)}
                        onChange={(change) => updateSlot(slot.id, { capacity: Number(change.target.value.replace(/\D/g, "")) || 1 })}
                      />
                    </>
                  ) : (
                    <>
                      <span className="min-w-[76px] text-[13px]">{formatClockLabel(slot.time)}</span>
                      <span className="text-[12px] text-white/70" data-open-seats>
                        {(() => {
                          const booked = guestCounts[instantKey(slotInstant(slot))] ?? soldByKey[instantKey(slotInstant(slot))] ?? 0;
                          const seats = openSeats(slot.capacity, booked);
                          return `Capacity ${seats.capacity} · Booked ${seats.booked} · Remaining ${seats.remaining}`;
                        })()}
                      </span>
                    </>
                  )}
                  <button type="button" aria-label="Edit time slot" className="ml-auto text-white/50" onClick={() => setEditing((current) => (current === slot.id ? null : slot.id))}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Remove time slot"
                    className="text-white/50"
                    onClick={() => setDraft((current) => ({ ...current, slots: current.slots.filter((item) => item.id !== slot.id) }))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={addSlot} className="mt-3 flex h-10 w-full items-center justify-center rounded-xl border border-dashed border-[#2563eb]/50 text-[13px] text-[#8eb6ff]">
              + Add Time Slot
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-[12px]"
            onClick={() => {
              const text = JSON.stringify(draft);
              void navigator.clipboard?.writeText(text).catch(() => undefined);
              sessionStorage.setItem("wingman-availability-copy", text);
              setMessage("Availability copied.");
            }}
          >
            <Copy className="h-3.5 w-3.5" /> Copy Availability
          </button>
          <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-[12px]" onClick={() => { setPicked([]); setApplyOpen(true); }}>
            <CalendarDays className="h-3.5 w-3.5" /> Apply to Multiple Events
          </button>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-400/40 px-3 text-[12px] text-rose-200"
            onClick={() => {
              if (!window.confirm("Clear every date and time on this event?")) return;
              const next = { ...draft, slots: [] };
              setDraft(next);
              void persist(next, "clear_availability");
            }}
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear All
          </button>
          <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-[12px] xl:hidden" onClick={() => setPreviewOpen(true)}>
            <Eye className="h-3.5 w-3.5" /> Preview customer view
          </button>
        </div>
        {error ? <p className="mt-3 text-[12px] text-rose-200">{error}</p> : null}
        {message ? <p className="mt-3 text-[12px] text-emerald-200">{message}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="h-10 rounded-xl border border-white/15 px-4 text-[13px]"
            onClick={() => {
              const restored = readSchedule(JSON.parse(savedKey)) ?? { bookingEnabled: false, slots: [] };
              setDraft(restored);
              setError("");
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            className="h-10 rounded-xl bg-[#2563eb] px-4 text-[13px] font-semibold disabled:opacity-50"
            onClick={() => {
              void persist(draft, "save_availability").then((next) => {
                if (next) setMessage(dirty ? "Availability saved." : "Availability saved.");
              });
            }}
          >
            {busy ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>

      <aside className="hidden xl:block">
        <p className="mb-2 flex items-center gap-1.5 text-[12px] text-white/50"><Eye className="h-3.5 w-3.5" /> Customer View (Preview)</p>
        <p className="mb-2 text-[11px] text-white/35">Saved times for {miamiWeekdayHeading(date)} only. Unsaved checks stay off this preview until you save.</p>
        <AdminPhonePreview model={previewModel} focusDate={date} onContinue={continueToNext} />
      </aside>

      {previewOpen ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black xl:hidden">
          <CustomerDateTime model={previewModel} preview onBack={() => setPreviewOpen(false)} onContinue={continueToNext} />
        </div>
      ) : null}

      {applyOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="max-h-[80dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-[#0c1424] p-4">
            <h3 className="text-[16px] font-semibold">Apply to multiple events</h3>
            <p className="mt-1 text-[12px] text-white/45">Copies this schedule onto the events you check. Prices stay as they are.</p>
            <ul className="mt-3 space-y-2">
              {events
                .filter((row) => str(row.id) && str(row.id) !== str(event.id))
                .map((row) => {
                  const id = str(row.id);
                  return (
                    <li key={id}>
                      <label className="flex items-center gap-2 text-[13px]">
                        <input
                          type="checkbox"
                          checked={picked.includes(id)}
                          onChange={(change) =>
                            setPicked((current) =>
                              change.target.checked ? [...current, id] : current.filter((item) => item !== id),
                            )
                          }
                        />
                        <span className="truncate">{str(row.name)}</span>
                        <span className="truncate text-white/40">{str(row.venue_name)}</span>
                      </label>
                    </li>
                  );
                })}
            </ul>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="h-10 rounded-xl border border-white/15 px-3 text-[13px]" onClick={() => setApplyOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || picked.length === 0}
                className="h-10 rounded-xl bg-[#2563eb] px-3 text-[13px] font-semibold disabled:opacity-50"
                onClick={() => {
                  void persist(draft, "apply_availability", picked).then((next) => {
                    if (!next) return;
                    setApplyOpen(false);
                    setMessage(`Applied to ${picked.length + 1} events.`);
                  });
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AdminPhonePreview({
  model,
  focusDate,
  onContinue,
}: {
  model: DateTimeModel;
  focusDate: string;
  onContinue: (slot: ScheduleSlotView) => void;
}) {
  const dates = [...new Set(model.slots.map((slot) => slot.date))];
  const [date, setDate] = useState(focusDate);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  useEffect(() => {
    setDate(focusDate);
    setStartsAt(null);
  }, [focusDate]);
  const times = model.slots.filter((slot) => slot.date === date);
  const selected = times.find((slot) => slot.startsAt === startsAt && slot.bookable) ?? null;

  return (
    <div className="mx-auto w-[280px] rounded-[32px] border border-white/15 bg-[#0a0e16] p-2 shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
      <div className="overflow-hidden rounded-[26px] bg-[#070b14]">
        <div className="flex items-center justify-between px-4 pt-2 text-[10px] text-white/70">
          <span>9:41</span>
          <span className="h-4 w-20 rounded-full bg-black" />
          <span>LTE</span>
        </div>
        <div className="relative h-28 bg-[#111827]">
          {model.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={model.photo} alt="" className="h-full w-full object-cover" />
          ) : null}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#070b14] to-transparent p-3">
            <p className="text-[14px] font-semibold leading-4">{model.title}</p>
            <p className="text-[11px] text-white/60">{model.venue}</p>
          </div>
        </div>
        <div className="px-3 pb-3">
          <p className="text-[12px] font-medium">Select a Date</p>
          <div className="mt-2 flex gap-1.5 overflow-x-auto">
            {dates.length === 0 ? <p className="text-[11px] text-white/40">No bookable dates.</p> : null}
            {dates.map((day) => {
              const chip = miamiDateChip(day);
              const on = date === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => {
                    if (day === date) return;
                    setDate(day);
                    setStartsAt(null);
                  }}
                  className={`min-w-[68px] rounded-full border px-2 py-1.5 text-center text-[11px] ${on ? "border-[#FF1478] bg-[#FF1478] text-white" : "border-white/25 bg-black text-white/80"}`}
                >
                  <span className="block">{chip.weekday}</span>
                  <span className="block font-semibold">{chip.monthDay}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[12px] font-medium">Select a Time</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {times.map((slot) => {
              const on = selected?.id === slot.id;
              return (
                <button
                  key={slot.id}
                  type="button"
                  disabled={!slot.bookable}
                  onClick={() => {
                    if (slot.bookable) setStartsAt(slot.startsAt);
                  }}
                  className={`h-9 rounded-full border text-[11px] font-semibold ${on ? "border-[#FF1478] bg-[#FF1478] text-white" : "border-white/25 bg-black text-white/80"} disabled:text-white/30`}
                >
                  {slot.bookable ? slot.timeLabel : "Full"}
                </button>
              );
            })}
          </div>
          {model.priceLine ? <p className="mt-2 text-[10px] text-white/45">{model.priceLine}</p> : null}
          <button
            type="button"
            disabled={!selected}
            onClick={() => {
              if (selected) onContinue(selected);
            }}
            className="mt-3 flex h-9 w-full items-center justify-center rounded-full border border-[#FF1478] bg-[#FF1478] text-[12px] font-semibold text-white disabled:border-white/20 disabled:bg-transparent disabled:text-white/35"
          >
            Continue →
          </button>
        </div>
      </div>
    </div>
  );
}
