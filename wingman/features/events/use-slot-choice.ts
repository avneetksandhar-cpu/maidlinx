"use client";

import { instantKey, selectionAfterDateChange, type ScheduleSlotView } from "@/lib/events/availability";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export function useSlotChoice(slots: ScheduleSlotView[], initialStartsAt?: string | null) {
  const dates = useMemo(() => [...new Set(slots.map((slot) => slot.date))], [slots]);
  const matched = useMemo(() => {
    if (!initialStartsAt) return null;
    const key = instantKey(initialStartsAt);
    if (!key) return null;
    return slots.find((slot) => slot.bookable && instantKey(slot.startsAt) === key) ?? null;
  }, [slots, initialStartsAt]);
  const [date, setDate] = useState<string | null>(matched?.date ?? dates[0] ?? null);
  const [startsAt, setStartsAt] = useState<string | null>(matched?.startsAt ?? null);
  const userChangedDate = useRef(false);

  useEffect(() => {
    setDate((current) => {
      if (userChangedDate.current && current && dates.includes(current)) return current;
      if (matched && dates.includes(matched.date) && !userChangedDate.current) return matched.date;
      if (current && dates.includes(current)) return current;
      return dates[0] ?? null;
    });
  }, [dates, matched]);

  useEffect(() => {
    setStartsAt((current) => {
      if (current && slots.some((slot) => slot.date === date && instantKey(slot.startsAt) === instantKey(current) && slot.bookable)) {
        return current;
      }
      if (!userChangedDate.current && matched && date === matched.date) return matched.startsAt;
      return null;
    });
  }, [date, slots, matched]);

  const chooseDate = useCallback((next: string) => {
    if (next !== date) userChangedDate.current = true;
    const result = selectionAfterDateChange({ date, startsAt }, next);
    setDate(result.date);
    setStartsAt(result.startsAt);
  }, [date, startsAt]);

  const chooseTime = useCallback((slot: ScheduleSlotView) => {
    if (!slot.bookable || slot.date !== date) return;
    setStartsAt(slot.startsAt);
  }, [date]);

  const times = slots.filter((slot) => slot.date === date);
  const selected = times.find((slot) => slot.startsAt === startsAt && slot.bookable) ?? null;
  return { date, dates, times, selected, chooseDate, chooseTime };
}
