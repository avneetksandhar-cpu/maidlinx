"use client";

import { PhotoFallback } from "@/components/ui/PhotoFallback";
import { PhoneEmpty, PhoneNotice, PhonePage, PhoneStatus, phoneCardClass } from "@/features/admin/phone-ui";
import type { AdminHome } from "@/lib/admin/types";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

function miamiLabel(now = new Date()): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(now);
}

export function PhoneDashboard() {
  const [data, setData] = useState<AdminHome | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/operator/admin-home", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(response.status === 401 || response.status === 403 ? "Sign in as a Wingman admin." : "Today's desk could not load.");
      }
      setData((await response.json()) as AdminHome);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Today's desk could not load.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const attention = data?.notifications ?? [];
  const todayBookings = data?.todayBookings ?? [];
  const tonight = data?.tonight ?? [];
  const attentionHref = attention[0]?.href || "/operator/bookings?status=pending_requests";

  return (
    <PhonePage>
      <div className="flex items-end justify-between gap-3 px-4 pt-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-none tracking-[-0.03em]">Overview</h1>
          <p className="mt-2 text-[13px] text-white/50">{miamiLabel()} · Miami</p>
        </div>
        <div className="flex shrink-0 flex-col gap-2">
          <Link href="/admin/events?add=event" className="inline-flex h-11 items-center justify-center rounded-full bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-3.5 text-[13px] font-semibold text-white">
            + Add Event
          </Link>
          <Link href="/operator/directory?add=1" className="inline-flex h-11 items-center justify-center rounded-full border border-white/15 px-3.5 text-[13px] font-semibold text-white">
            + Add Venue
          </Link>
        </div>
      </div>

      <PhoneNotice tone="error">{error}</PhoneNotice>
      {!data && !error ? <p className="px-4 pt-6 text-sm text-white/45">Loading today's work…</p> : null}

      {data ? (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 px-4">
            <CountLink href={`/operator/bookings?when=today`} label="Today's bookings" value={todayBookings.length} />
            <CountLink href="/operator/events" label="Tonight's events" value={tonight.length} />
            <CountLink href={attentionHref} label="Needs attention" value={attention.length} />
          </div>

          <section className="mt-6 px-4" aria-labelledby="tonight-schedule">
            <h2 id="tonight-schedule" className="text-[22px] font-semibold tracking-[-0.03em]">
              Tonight's schedule
            </h2>
            {tonight.length === 0 ? (
              <PhoneEmpty title="Nothing tonight" body="Published events for this Miami date show up here with a door list." />
            ) : (
              <ul className="mt-3 space-y-3">
                {tonight.map((event) => (
                  <li key={event.id} className={`overflow-hidden ${phoneCardClass}`}>
                    <div className="relative h-[128px]">
                      <PhotoFallback src={event.photoUrl || null} alt="" label={event.name} tone="nightlife" hideLabel eager />
                    </div>
                    <div className="p-3.5">
                      <p className="text-[16px] font-semibold">{event.name}</p>
                      <p className="mt-1 text-[13px] text-white/70">
                        {event.startTime} · {event.bookedGuests} booked {event.bookedGuests === 1 ? "guest" : "guests"}
                      </p>
                      <p className="mt-0.5 text-[13px] text-white/45">{event.venue}</p>
                      <Link
                        href={`/operator/events?event=${event.id}`}
                        className="mt-3 inline-flex h-11 items-center rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-3.5 text-[14px] font-semibold text-white"
                      >
                        Open door list
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-6 px-4" aria-labelledby="today-bookings">
            <h2 id="today-bookings" className="text-[22px] font-semibold tracking-[-0.03em]">
              Today's bookings
            </h2>
            {todayBookings.length === 0 ? (
              <PhoneEmpty title="No bookings today" body="Paid and upcoming requests for this Miami date show up here." />
            ) : (
              <ul className="mt-3 space-y-3">
                {todayBookings.map((row) => (
                  <li key={row.id}>
                    <Link href={`/operator/bookings/${row.id}`} className={`block p-3.5 ${phoneCardClass}`}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[16px] font-semibold">{row.guest}</p>
                        <PhoneStatus tone={row.status === "Cancelled" ? "red" : row.status === "Confirmed" || row.status === "Completed" ? "green" : "amber"}>
                          {row.status}
                        </PhoneStatus>
                      </div>
                      <p className="mt-1 text-[13px] text-white/70">{row.eventVenue}</p>
                      <p className="mt-1 text-[13px] text-white/50">
                        {row.when} · {row.partySize} {row.partySize === 1 ? "guest" : "guests"}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-6 px-4" aria-labelledby="needs-attention">
            <h2 id="needs-attention" className="text-[22px] font-semibold tracking-[-0.03em]">
              Needs attention
            </h2>
            {attention.length === 0 ? (
              <PhoneEmpty title="Nothing waiting" body="Support, unpaid bookings, and refunds that need a decision appear here." />
            ) : (
              <ul className="mt-3 space-y-2">
                {attention.map((note) => (
                  <li key={note.id}>
                    <Link href={note.href} className={`block p-3.5 ${phoneCardClass}`}>
                      <p className="text-[15px] font-semibold">{note.label}</p>
                      <p className="mt-1 text-[13px] text-white/55">{note.detail || "Open to review"}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

        </>
      ) : null}
    </PhonePage>
  );
}

function CountLink({ href, label, value }: { href: string; label: string; value: number }) {
  return (
    <Link href={href} className={`block p-3.5 ${phoneCardClass}`}>
      <p className="text-[28px] font-semibold leading-none">{value}</p>
      <p className="mt-2 text-[13px] text-white/55">{label}</p>
    </Link>
  );
}

