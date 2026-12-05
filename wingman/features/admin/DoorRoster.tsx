"use client";

import { ProfileThumb } from "@/features/admin/ProfileThumb";
import { doorArrivalSummary, type DoorArrivalSummary, type PaymentMode } from "@/lib/events/phone-desk";
import { doorGuestStatus, doorRosterSummary, filterDoorRoster, type DoorRosterFilter } from "@/lib/events/door-roster";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { Check, ChevronRight, Search, Ticket, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type DoorBooking = {
  id: string;
  guestName?: string;
  profileId?: string | null;
  photoUrl?: string | null;
  partySize: number;
  cancelled: boolean;
  statusLabel: string;
  paymentMode: PaymentMode;
  when: string;
  arrivedAt: string | null;
  idShownAt: string | null;
  passCode?: string | null;
  ageVerified?: boolean;
  assignedWingmanName?: string | null;
};

type DoorList = {
  eventName: string;
  venueName: string;
  bookings: DoorBooking[];
  guestTotal: number;
  arrival: DoorArrivalSummary;
};

const FILTERS: Array<{ key: DoorRosterFilter; label: string }> = [
  { key: "expected", label: "Expected" },
  { key: "arrived", label: "Arrived" },
  { key: "all", label: "All" },
];

export function DoorRoster({
  eventId,
  returnTo,
  bare = false,
  showTitle = true,
}: {
  eventId: string;
  returnTo: string;
  bare?: boolean;
  showTitle?: boolean;
}) {
  const [door, setDoor] = useState<DoorList | null>(null);
  const [doorError, setDoorError] = useState("");
  const [guestQuery, setGuestQuery] = useState("");
  const [filter, setFilter] = useState<DoorRosterFilter>("expected");
  const [checkBusy, setCheckBusy] = useState("");
  const [banner, setBanner] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const applyDoor = useCallback((payload: Partial<DoorList> & { bookings?: DoorBooking[] }) => {
    const bookings = payload.bookings ?? [];
    setDoor({
      eventName: payload.eventName ?? "",
      venueName: payload.venueName ?? "",
      bookings,
      guestTotal: Number(payload.guestTotal ?? 0),
      arrival: payload.arrival ?? doorArrivalSummary(bookings),
    });
    setDoorError("");
  }, []);

  const loadDoor = useCallback(async () => {
    const response = await fetch(`/api/operator/events?door=${encodeURIComponent(eventId)}`, { cache: "no-store" });
    const payload = (await response.json().catch(() => ({}))) as Partial<DoorList> & { error?: string };
    if (!response.ok || payload.error) throw new Error(payload.error || "Door list could not load.");
    applyDoor(payload);
  }, [applyDoor, eventId]);

  useEffect(() => {
    let cancelled = false;
    void loadDoor().catch((reason: unknown) => {
      if (!cancelled) setDoorError(reason instanceof Error ? reason.message : "Door list could not load.");
    });
    return () => {
      cancelled = true;
    };
  }, [loadDoor]);

  useLiveCatalog(() => {
    void loadDoor().catch(() => undefined);
  }, true);

  async function checkIn(booking: DoorBooking, field: "arrived" | "id_shown", mark: boolean) {
    setCheckBusy(`${booking.id}:${field}:${mark ? "on" : "off"}`);
    setBanner("");
    try {
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "door_checkin", eventId, requestId: booking.id, field, mark }),
      });
      const payload = (await response.json().catch(() => ({}))) as Partial<DoorList> & { error?: string };
      if (!response.ok || payload.error) throw new Error(payload.error || "Check-in could not be saved.");
      applyDoor(payload);
    } catch (reason) {
      setBanner(reason instanceof Error ? reason.message : "Check-in could not be saved.");
      try {
        await loadDoor();
      } catch {
        // The banner already explains the failed check-in.
      }
    } finally {
      setCheckBusy("");
    }
  }

  const visible = filterDoorRoster(door?.bookings ?? [], filter, guestQuery);
  const open = door?.bookings.find((booking) => booking.id === openId) ?? null;
  const summary = door ? doorRosterSummary(door.guestTotal, door.arrival.arrivedGuests) : "";

  return (
    <section aria-label="Door list" data-door-list className={bare ? "" : "overflow-hidden rounded-[28px] border border-[#7EC8FF]/25 bg-transparent p-0 text-white md:p-0"}>
      {showTitle && door?.eventName ? (
        <p className="truncate text-[13px] text-[#B7D4EE]">
          {door.eventName}
          {door.venueName ? ` · ${door.venueName}` : ""}
        </p>
      ) : null}
      {door ? <p className="mt-4 text-[15px] font-medium text-white">{summary}</p> : <p className="mt-4 text-[14px] text-[#B7D4EE]">{doorError || "Loading door list…"}</p>}
      <div className="mt-4 flex min-w-0 flex-col gap-3 md:flex-row md:items-center">
        <label className="relative block min-w-0 flex-1">
          <span className="sr-only">Search name or booking code</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9EC4E4]" aria-hidden />
          <input
            value={guestQuery}
            onChange={(event) => setGuestQuery(event.target.value)}
            placeholder="Search name or booking code"
            aria-label="Search name or booking code"
            className="h-12 w-full min-w-0 rounded-xl border border-[#7EC8FF]/35 bg-[#082E58] pl-10 pr-3 text-[15px] text-white outline-none placeholder:text-[#9EC4E4]"
          />
        </label>
        <div className="flex min-w-0 items-center gap-1" role="group" aria-label="Guest status">
          {FILTERS.map((item) => {
            const on = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(item.key)}
                className={`h-11 shrink-0 rounded-xl px-4 text-[14px] font-semibold ${on ? "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white" : "text-[#B7D4EE]"}`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
      {banner ? <p className="mt-3 text-[13px] text-[#F3B4C4]">{banner}</p> : null}
      {door && visible.length === 0 ? (
        <p className="mt-4 text-[14px] text-[#B7D4EE]">{guestQuery.trim() ? "No guest matches that search." : "No guests in this view."}</p>
      ) : null}

      <div className="mt-4 hidden min-w-0 md:block">
        <div className="grid grid-cols-[minmax(0,1.6fr)_72px_120px_140px] px-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#9EC4E4]">
          <span>Guest</span>
          <span>Party</span>
          <span>Status</span>
          <span>Action</span>
        </div>
        <ul className="mt-2 divide-y divide-[#7EC8FF]/15">
          {visible.map((booking) => (
            <GuestRow key={booking.id} booking={booking} onOpen={() => setOpenId(booking.id)} />
          ))}
        </ul>
      </div>

      <ul className="mt-3 divide-y divide-[#7EC8FF]/15 md:hidden">
        {visible.map((booking) => {
          const name = booking.guestName || "Guest";
          return (
            <li key={booking.id}>
              <button type="button" onClick={() => setOpenId(booking.id)} className="flex w-full items-center gap-3 py-3 text-left" data-door-booking={booking.id}>
                <ProfileThumb name={name} photoUrl={booking.photoUrl} profileId={booking.profileId} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-semibold">{name}</span>
                  {booking.assignedWingmanName ? (
                    <span className="block truncate text-[12px] text-[#9EC4E4]">Wingman: {booking.assignedWingmanName}</span>
                  ) : null}
                </span>
                <span className="text-[15px] text-[#B7D4EE]">{booking.partySize}</span>
                <ChevronRight className="h-4 w-4 text-[#9EC4E4]" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>

      {open ? (
        <CheckInSheet
          booking={open}
          returnTo={returnTo}
          busy={checkBusy}
          onClose={() => setOpenId(null)}
          onCheck={(field, mark) => void checkIn(open, field, mark)}
        />
      ) : null}
    </section>
  );
}

function GuestRow({ booking, onOpen }: { booking: DoorBooking; onOpen: () => void }) {
  const name = booking.guestName || "Guest";
  const status = doorGuestStatus(booking);
  return (
    <li data-door-booking={booking.id} className="grid grid-cols-[minmax(0,1.6fr)_72px_120px_140px] items-center px-2 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <ProfileThumb name={name} photoUrl={booking.photoUrl} profileId={booking.profileId} size={40} />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold">{name}</span>
          {booking.assignedWingmanName ? (
            <span className="block truncate text-[12px] text-[#9EC4E4]">Wingman: {booking.assignedWingmanName}</span>
          ) : null}
        </span>
      </div>
      <span className="text-[15px] text-[#D5E8F8]">{booking.partySize}</span>
      <span>
        <StatusPill status={status} />
      </span>
      <span>
        {booking.cancelled ? (
          <span className="text-[13px] text-[#9EC4E4]">Check-in closed</span>
        ) : (
          <button type="button" onClick={onOpen} className="h-11 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-3 text-[14px] font-semibold text-white">
            {booking.arrivedAt ? "Checked in" : "Check in"}
          </button>
        )}
      </span>
    </li>
  );
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === "Arrived"
      ? "bg-[#1A56F0]/35 text-[#D7EEFF]"
      : status === "Cancelled" || status === "Refunded"
        ? "bg-[#C46B86]/30 text-[#F3B4C4]"
        : "bg-white/10 text-[#D5E8F8]";
  return (
    <span data-door-status={status} className={`inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-semibold ${tone}`}>
      {status}
    </span>
  );
}

function idCheckedLabel(booking: DoorBooking): string {
  const checked = booking.idShownAt ? "ID checked" : "ID not checked";
  return booking.ageVerified ? `${checked} · 21+` : checked;
}

function CheckInSheet({
  booking,
  returnTo,
  busy,
  onClose,
  onCheck,
}: {
  booking: DoorBooking;
  returnTo: string;
  busy: string;
  onClose: () => void;
  onCheck: (field: "arrived" | "id_shown", mark: boolean) => void;
}) {
  const name = booking.guestName || "Guest";
  const saving = Boolean(busy);
  const guests = booking.partySize === 1 ? "1 guest" : `${booking.partySize} guests`;
  return (
    <div
      className="fixed inset-y-0 right-0 z-[60] flex items-end justify-center left-[72px] lg:left-[240px] lg:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Check in ${name}`}
    >
      <button type="button" className="absolute inset-0 bg-black/45" aria-label="Close check-in" onClick={onClose} />
      <div className="relative z-10 max-h-[min(88dvh,720px)] w-full min-w-0 overflow-y-auto rounded-t-[28px] border border-[#7EC8FF]/30 bg-[#082E58] px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 text-white shadow-2xl lg:max-w-[440px] lg:rounded-[28px] lg:pb-5">
        <div className="flex min-w-0 items-start gap-4">
          <ProfileThumb name={name} photoUrl={booking.photoUrl} profileId={booking.profileId} size={96} />
          <div className="min-w-0 flex-1 pt-1">
            <h2 className="truncate text-[22px] font-bold tracking-[-0.02em]">{name}</h2>
            <p className="mt-2 flex min-w-0 items-start gap-2 text-[14px] text-[#B7D4EE]">
              <Ticket className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{booking.passCode ? `Booking code: ${booking.passCode}` : "No booking code"}</span>
            </p>
            <p className="mt-1.5 flex items-center gap-2 text-[14px] text-[#B7D4EE]">
              <Users className="h-4 w-4 shrink-0" aria-hidden />
              {guests}
            </p>
            {booking.assignedWingmanName ? (
              <p className="mt-1.5 text-[14px] text-[#D5E8F8]">Wingman: {booking.assignedWingmanName}</p>
            ) : null}
            <p className={`mt-1.5 flex items-center gap-2 text-[14px] font-medium ${booking.idShownAt ? "text-[#8EE0B0]" : "text-[#B7D4EE]"}`}>
              <Check className="h-4 w-4 shrink-0" aria-hidden />
              {idCheckedLabel(booking)}
            </p>
          </div>
        </div>
        {booking.cancelled ? (
          <p className="mt-5 text-[14px] text-[#B7D4EE]">Cancelled and refunded bookings cannot be checked in.</p>
        ) : (
          <div className="mt-5 space-y-2">
            <button
              type="button"
              data-door-arrived={booking.id}
              disabled={saving || Boolean(booking.arrivedAt)}
              onClick={() => onCheck("arrived", true)}
              className="h-12 w-full rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[16px] font-semibold text-white disabled:opacity-60"
            >
              {busy === `${booking.id}:arrived:on` ? "Saving…" : booking.arrivedAt ? "Arrived" : "Confirm check-in"}
            </button>
            {booking.arrivedAt ? (
              <button
                type="button"
                data-door-undo-arrived={booking.id}
                disabled={saving}
                onClick={() => onCheck("arrived", false)}
                className="h-11 w-full rounded-xl border border-[#7EC8FF]/40 text-[15px] font-semibold text-white disabled:opacity-60"
              >
                {busy === `${booking.id}:arrived:off` ? "Saving…" : "Undo arrived"}
              </button>
            ) : null}
            <button
              type="button"
              data-door-id-shown={booking.id}
              data-door-undo-id={booking.idShownAt ? booking.id : undefined}
              disabled={saving}
              onClick={() => onCheck("id_shown", !booking.idShownAt)}
              className="h-11 w-full rounded-xl text-[14px] font-semibold text-[#8FD0FF] disabled:opacity-60"
            >
              {busy.startsWith(`${booking.id}:id_shown:`) ? "Saving…" : booking.idShownAt ? "Undo ID checked" : "Mark ID checked"}
            </button>
          </div>
        )}
        <Link href={`/operator/bookings/${booking.id}?from=${encodeURIComponent(returnTo)}`} className="mt-2 flex h-11 items-center justify-center text-[14px] font-semibold text-[#8FD0FF]">
          Open booking
        </Link>
      </div>
    </div>
  );
}
