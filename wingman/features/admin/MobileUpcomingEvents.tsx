"use client";

import { miamiWhenLabel, phoneEventStatus, SERIF } from "@/features/admin/mobile-event-format";
import {
  draftMissingPhoto,
  eventIsTonight,
  isImportQueueEvent,
  paymentModeLabel,
  tonightStartSortKey,
  type PaymentMode,
} from "@/lib/events/phone-desk";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type CardAlert = { paymentId: string; requestId: string; guests: number; mode: PaymentMode };

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

function alertsOf(event: Record<string, unknown>): CardAlert[] {
  const raw = event.booking_alerts;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const alerts: CardAlert[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const paymentId = str(row.paymentId);
    const requestId = str(row.requestId);
    if (!paymentId || !requestId || seen.has(paymentId)) continue;
    seen.add(paymentId);
    const mode = row.mode === "test" || row.mode === "live" ? row.mode : "unknown";
    alerts.push({ paymentId, requestId, guests: Number(row.guests) || 0, mode });
  }
  return alerts;
}

/** Phone admin home: Add Event, then tonight, then the rest of the desk. */
export function MobileUpcomingEvents({ phoneOnly = true }: { heading?: string; phoneOnly?: boolean }) {
  const [events, setEvents] = useState<Array<Record<string, unknown>> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/operator/events");
        if (!response.ok) {
          throw new Error(
            response.status === 401 || response.status === 403
              ? "Sign in as a Wingman admin to view this desk."
              : "Tonight’s events could not load.",
          );
        }
        const payload = (await response.json()) as { events?: Array<Record<string, unknown>> };
        if (cancelled) return;
        setEvents(Array.isArray(payload.events) ? payload.events : []);
        setError("");
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Tonight’s events could not load.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const active = useMemo(
    () => (events ?? []).filter((event) => phoneEventStatus(event) !== "Archived"),
    [events],
  );
  const tonight = useMemo(
    () =>
      active
        .filter((event) => eventIsTonight(event))
        .slice()
        .sort((a, b) => tonightStartSortKey(a) - tonightStartSortKey(b) || str(a.name).localeCompare(str(b.name))),
    [active],
  );
  const importCount = useMemo(() => active.filter((event) => isImportQueueEvent(event)).length, [active]);
  const photoCount = useMemo(
    () => active.filter((event) => draftMissingPhoto(event) || Boolean(str(event.photo_flag))).length,
    [active],
  );

  return (
    <section className={phoneOnly ? "lg:hidden" : undefined}>
      <div className="mx-auto w-full max-w-[430px] overflow-x-hidden pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
        <h2 className="text-[40px] leading-none tracking-tight text-[#f4e7c8]" style={SERIF}>
          Tonight
        </h2>
        <Link
          href="/admin/events/new"
          className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] text-[16px] font-semibold text-white shadow-[0_10px_28px_rgba(37,99,235,0.35)]"
        >
          <Plus className="h-5 w-5" aria-hidden />
          Add Event
        </Link>
        {error ? <p className="mt-4 text-sm text-rose-200">{error}</p> : null}
        {!events && !error ? <p className="mt-4 text-sm text-white/45">Loading events…</p> : null}
        {events && tonight.length === 0 ? <p className="mt-4 text-sm text-white/45">No events tonight.</p> : null}
        <ul className="mt-4 space-y-3">
          {tonight.map((event) => {
            const id = str(event.id);
            const booked = Number(event.sold_seats ?? 0) || 0;
            const remaining = event.remaining_seats == null || event.remaining_seats === "" ? null : Number(event.remaining_seats);
            const openSeatsKnown = remaining != null && Number.isFinite(remaining);
            const alerts = alertsOf(event);
            return (
              <li key={id} className="overflow-hidden rounded-2xl border border-white/10 bg-[#0c1424] p-3">
                <p className="truncate text-[20px] font-semibold">{str(event.name) || "Untitled event"}</p>
                <p className="mt-1 text-[14px] text-white/70">{str(event.venue_name) || "Venue TBD"}</p>
                <p className="mt-1 text-[14px] text-white/80">{miamiWhenLabel(event.starts_at, event.local_date, event.local_time_text)}</p>
                <p className="mt-1 text-[14px] text-white/70">
                  {booked} {booked === 1 ? "guest" : "guests"} booked
                  {openSeatsKnown ? ` · ${remaining} open ${remaining === 1 ? "seat" : "seats"}` : ""}
                </p>
                {alerts.map((alert) => (
                  <Link
                    key={alert.paymentId}
                    href={`/operator/bookings/${alert.requestId}?from=${encodeURIComponent("/admin")}`}
                    data-booking-alert={alert.paymentId}
                    className="mt-2 block text-[13px] font-semibold text-[#ffd0e4]"
                  >
                    New booking · {alert.guests} {alert.guests === 1 ? "guest" : "guests"} · {paymentModeLabel(alert.mode)}
                  </Link>
                ))}
                <Link
                  href={`/admin/events/${id}/door`}
                  className="mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-[#2563eb] text-[16px] font-semibold text-white"
                >
                  Door list
                </Link>
                <Link href={`/admin/events/${id}`} className="mt-2 flex h-11 w-full items-center justify-center rounded-xl border border-white/15 text-[14px] font-semibold">
                  Edit event
                </Link>
              </li>
            );
          })}
        </ul>

        <section className="mt-8" aria-label="More tools">
          <h3 className="text-[22px] leading-none text-[#f4e7c8]" style={SERIF}>
            More tools
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link href="/admin/events?lane=imports" className="flex min-h-14 flex-col justify-center rounded-xl border border-white/15 px-3 py-2">
              <span className="text-[14px] font-semibold">Imports</span>
              <span className="text-[12px] text-white/50">{importCount} waiting</span>
            </Link>
            <Link href="/operator/event-sync" className="flex min-h-14 flex-col justify-center rounded-xl border border-white/15 px-3 py-2">
              <span className="text-[14px] font-semibold">Photo warnings</span>
              <span className="text-[12px] text-white/50">{photoCount} to review</span>
            </Link>
            <Link href="/operator/analytics" className="flex min-h-14 items-center rounded-xl border border-white/15 px-3 text-[14px] font-semibold">
              Reports
            </Link>
            <Link href="/operator/settings" className="flex min-h-14 items-center rounded-xl border border-white/15 px-3 text-[14px] font-semibold">
              Settings
            </Link>
          </div>
        </section>
      </div>
    </section>
  );
}
