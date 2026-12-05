"use client";

import { WingmanMark } from "@/components/brand/WingmanMark";
import { PhotoFallback } from "@/components/ui/PhotoFallback";
import { miamiDateChip, type ScheduleSlotView } from "@/lib/events/availability";
import { wallTimeInZoneToUtc } from "@/lib/events/timezone";
import { clockLabel } from "@/lib/places/hours";
import { useSlotChoice } from "@/features/events/use-slot-choice";
import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

export type DateTimeModel = {
  title: string;
  venue: string;
  place: string;
  photo: string | null;
  priceLine: string;
  categoryLine?: string;
  bookingEnabled: boolean;
  configured: boolean;
  slots: ScheduleSlotView[];
  mode?: "official" | "open" | "availability";
  dateHeading?: string;
  timeHeading?: string;
  notice?: string | null;
  eventLine?: string | null;
  venueHoursLine?: string | null;
  attribution?: string | null;
  closedDates?: string[];
  allowCustomTime?: boolean;
  preselectStartsAt?: string | null;
  mapSrc?: string | null;
};

export function CustomerDateTime({
  model,
  onBack,
  onContinue,
  preview = false,
  initialStartsAt = null,
}: {
  model: DateTimeModel;
  onBack?: () => void;
  onContinue?: (slot: ScheduleSlotView) => void;
  preview?: boolean;
  /** Restores the Miami slot when coming back from guests. The date stays changeable. */
  initialStartsAt?: string | null;
}) {
  const [custom, setCustom] = useState<ScheduleSlotView | null>(null);
  const slots = useMemo(() => (custom ? [...model.slots, custom] : model.slots), [custom, model.slots]);
  const choice = useSlotChoice(slots, initialStartsAt ?? model.preselectStartsAt);
  const canContinue = Boolean(choice.selected);
  const availabilityOnly = model.mode === "availability";

  useEffect(() => {
    if (custom && custom.date === choice.date) choice.chooseTime(custom);
  }, [custom, choice.date, choice.chooseTime]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col overflow-x-hidden bg-black text-white">
      <div className="flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <WingmanMark size={28} />
        <span className="text-[18px] font-semibold">Wingman</span>
      </div>
      <h1 className="px-5 pt-4 text-[32px] font-semibold leading-9 tracking-tight">
        {model.dateHeading || "Choose date & time"}
      </h1>

      <div className="min-w-0 px-5 pt-4">
        <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#111111]">
          <div className="relative h-32 w-full">
            <PhotoFallback src={model.photo} alt={model.title || model.venue || "Experience"} hideLabel eager />
          </div>
          {model.mapSrc ? (
            <iframe
              title={`Street map for ${model.venue || model.title || "this listing"}`}
              src={model.mapSrc}
              className="h-36 w-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          ) : null}
          <div className="px-4 py-4">
            <p className="text-[20px] font-semibold leading-6">{model.title || "Experience"}</p>
            {model.categoryLine ? <p className="mt-1 text-[15px] text-white/70">{model.categoryLine}</p> : null}
            {model.priceLine ? <p className="mt-1 text-[15px] text-white/80">{model.priceLine}</p> : null}
          </div>
        </div>
      </div>

      <div className="mt-6 px-5">
        {model.eventLine ? <p className="text-[17px] font-semibold">{model.eventLine}</p> : null}
        {model.venueHoursLine ? <p className="mt-1 text-sm text-white/70">{model.venueHoursLine}</p> : null}
        {model.attribution ? <p className="mt-1 text-xs text-white/45">{model.attribution}</p> : null}
        {availabilityOnly ? <p className="mt-3 text-sm text-white/70">Only available dates and times are shown</p> : null}
        {availabilityOnly && model.slots.length === 0 ? (
          <p className="mt-2 text-sm text-white/70">No slots have been released.</p>
        ) : null}
        {model.notice && !availabilityOnly ? <p className="mt-3 text-sm leading-6 text-white/60">{model.notice}</p> : null}
        <p className="mt-4 text-[15px] font-semibold">{availabilityOnly ? "Available dates" : "Dates"}</p>
        {choice.dates.length === 0 && (model.closedDates?.length ?? 0) === 0 ? (
          <p className="mt-3 text-sm text-white/55">
            {availabilityOnly ? "No slots have been released." : "No bookable dates yet."}
          </p>
        ) : (
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {choice.dates.map((day) => {
              const chip = miamiDateChip(day);
              const selected = choice.date === day;
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => choice.chooseDate(day)}
                  className={`min-h-14 min-w-[92px] shrink-0 rounded-2xl border px-3 py-2 text-center ${
                    selected ? "border-[#FF1478] bg-[#FF1478] text-white" : "border-white/25 bg-black text-white"
                  }`}
                >
                  <span className={`block text-[12px] ${selected ? "text-white/70" : "text-white/55"}`}>{chip.weekday}</span>
                  <span className="mt-0.5 block text-[13px] font-semibold">{chip.monthDay}</span>
                </button>
              );
            })}
            {(model.closedDates ?? []).map((day) => {
              const chip = miamiDateChip(day);
              return (
                <button
                  key={`closed-${day}`}
                  type="button"
                  disabled
                  className="min-h-14 min-w-[92px] shrink-0 rounded-2xl border border-white/10 bg-black px-3 py-2 text-center text-white/35"
                >
                  <span className="block text-[12px]">{chip.weekday}</span>
                  <span className="mt-0.5 block text-[13px] font-semibold">{chip.monthDay}</span>
                  <span className="mt-0.5 block text-[11px]">Closed</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-6 px-5">
        <p className="text-[15px] font-semibold">{model.timeHeading || "Times"}</p>
        {model.allowCustomTime && choice.date ? (
          <label className="mt-3 block text-sm text-white/70">
            Preferred time
            <input
              type="time"
              step={900}
              className="mt-2 h-12 w-full rounded-xl border border-white/25 bg-black px-3 text-[16px] text-white"
              onChange={(event) => {
                const value = event.target.value;
                if (!choice.date || !/^\d{2}:\d{2}$/.test(value)) return;
                const [hour, minute] = value.split(":").map(Number);
                if (hour === 0 && minute === 45) return;
                const instant = wallTimeInZoneToUtc(choice.date, hour, minute);
                if (!instant) return;
                const startsAt = instant.toISOString();
                if (new Date(startsAt).getTime() <= Date.now()) return;
                setCustom({
                  id: `preferred-${choice.date}T${value}`,
                  date: choice.date,
                  time: value,
                  timeLabel: hour < 5 ? `${miamiDateChip(choice.date).weekday} ${clockLabel(value)}` : clockLabel(value),
                  startsAt,
                  capacity: 0,
                  enabled: true,
                  sold: 0,
                  remaining: 1,
                  full: false,
                  past: false,
                  bookable: true,
                });
              }}
            />
          </label>
        ) : null}
        {choice.date && choice.times.length === 0 ? (
          <p className="mt-3 text-sm text-white/55">No times saved for this date.</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {choice.times.map((slot) => {
              const selected = choice.selected?.startsAt === slot.startsAt;
              return (
                <button
                  key={slot.id}
                  type="button"
                  disabled={!slot.bookable}
                  aria-pressed={selected}
                  onClick={() => choice.chooseTime(slot)}
                  className={`h-12 rounded-full border text-[15px] font-semibold ${
                    selected
                      ? "border-[#FF1478] bg-[#FF1478] text-white"
                      : slot.bookable
                        ? "border-white/25 bg-black text-white"
                        : "border-white/10 bg-black text-white/30"
                  }`}
                >
                  {slot.bookable ? slot.timeLabel : "Full"}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-8">
        <button
          type="button"
          disabled={!canContinue}
          onClick={() => {
            if (choice.selected) onContinue?.(choice.selected);
          }}
          className="flex h-[52px] w-full items-center justify-center rounded-full border border-[#FF1478] bg-[#FF1478] text-[16px] font-semibold text-white disabled:border-white/20 disabled:bg-transparent disabled:text-white/35"
        >
          {preview ? "Continue" : "Continue"} →
        </button>
      </div>
    </div>
  );
}
