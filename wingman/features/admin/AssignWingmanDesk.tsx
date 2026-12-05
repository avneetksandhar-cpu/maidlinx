"use client";

import { deskCard, deskGradient, deskInput, miamiWhen } from "@/features/admin/business-ui";
import { PhoneNotice, PhonePage } from "@/features/admin/phone-ui";
import { safeDeskReturn } from "@/lib/events/phone-desk";
import { UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type Candidate = {
  id: string;
  displayName: string;
  profileId: string | null;
  photoUrl: string | null;
  eligible: boolean;
  reason: string | null;
  current: boolean;
};

type Booking = {
  id: string;
  venue_name: string | null;
  event_name: string | null;
  photo_url?: string | null;
  starts_at: string;
  assigned_wingman_id?: string | null;
  wingman_name?: string | null;
};

function Face({ name, src, profileId }: { name: string; src: string | null; profileId?: string | null }) {
  const [failed, setFailed] = useState(false);
  const show = Boolean(src) && !failed;
  return (
    <span data-profile-id={profileId || undefined} className="block h-14 w-14 overflow-hidden rounded-full bg-[#123A62]">
      {show ? (
        <img src={src!} alt="" className="h-full w-full object-cover object-[center_18%]" onError={() => setFailed(true)} />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-[#9EC4E4]">
          <UserRound className="h-6 w-6" aria-hidden />
          <span className="sr-only">{name}</span>
        </span>
      )}
    </span>
  );
}

export function AssignWingmanDesk({ id }: { id: string }) {
  const router = useRouter();
  const back = safeDeskReturn(useSearchParams().get("from")) || `/operator/bookings/${id}`;
  const [booking, setBooking] = useState<Booking | null>(null);
  const [people, setPeople] = useState<Candidate[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function load() {
    void fetch(`/api/operator/bookings/${id}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload: { booking?: Booking } | null) => {
        if (!payload?.booking) {
          setError("That booking was not found.");
          return;
        }
        setBooking(payload.booking);
        setSelected((current) => current || payload.booking?.assigned_wingman_id || "");
      })
      .catch(() => setError("That booking was not found."));
    void fetch(`/api/operator/bookings?candidatesFor=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? response.json() : { wingmen: [] }))
      .then((payload: { wingmen?: Candidate[] }) => setPeople(payload.wingmen ?? []))
      .catch(() => setPeople([]));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return people;
    return people.filter((person) => person.displayName.toLowerCase().includes(needle));
  }, [people, query]);
  const chosen = people.find((person) => person.id === selected) ?? null;
  const place = booking?.venue_name || booking?.event_name || "Booking";
  const photo = (booking?.photo_url || "").startsWith("data:") ? "" : booking?.photo_url || "";

  async function assign() {
    if (!chosen || !chosen.eligible || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/operator/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: id,
          action: "reassign",
          wingmanId: chosen.id,
          expectedAssigneeId: booking?.assigned_wingman_id ?? "",
          reason: "Assigned from Bookings",
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "That Wingman could not be assigned. Your choice is still selected.");
        load();
        return;
      }
      router.push(back);
      router.refresh();
    } catch {
      setError("That Wingman could not be assigned. Your choice is still selected.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PhonePage>
      <div className="px-4 pt-2">
        <Link href={back} className="inline-flex min-h-11 items-center text-[16px] font-medium text-white">
          ← Back to booking
        </Link>
        <h1 className="mt-2 text-[32px] font-bold tracking-[-0.03em]">Assign Wingman</h1>
      </div>
      {booking ? (
        <div className={`mx-4 mt-3 flex items-center gap-3 p-3 ${deskCard}`}>
          <div className="h-14 w-14 overflow-hidden rounded-2xl bg-[#123A62]">
            {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : null}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[16px] font-semibold">{place}</p>
            <p className="text-[13px] text-[#D5E8F8]">{miamiWhen(booking.starts_at)}</p>
          </div>
        </div>
      ) : null}
      <label className="mx-4 mt-3 block">
        <span className="sr-only">Search Wingmen</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search Wingmen" aria-label="Search Wingmen" className={deskInput} />
      </label>
      <PhoneNotice tone="error">{error}</PhoneNotice>
      <ul className="mx-4 mt-3 space-y-3">
        {visible.map((person) => {
          const on = selected === person.id;
          return (
            <li key={person.id}>
              <button
                type="button"
                disabled={!person.eligible}
                onClick={() => setSelected(person.id)}
                className={`flex min-h-[72px] w-full items-center gap-3 p-3 text-left ${deskCard} ${on ? "border-[#3EC6FF]" : ""} ${person.eligible ? "" : "opacity-80"}`}
              >
                <Face name={person.displayName} src={person.photoUrl} profileId={person.profileId} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-semibold">{person.displayName}</span>
                  <span className={`mt-1 block text-[13px] ${person.eligible ? "text-[#7DDEA2]" : "text-[#D5E8F8]"}`}>
                    {person.current ? "Current assignment" : person.eligible ? "Available" : person.reason}
                  </span>
                </span>
                <span className={`h-6 w-6 shrink-0 rounded-full border ${on ? "border-[#3EC6FF] bg-[#3EC6FF]" : "border-[#7EC8FF]/50"}`} aria-hidden />
              </button>
            </li>
          );
        })}
        {visible.length === 0 ? <li className="text-[14px] text-[#B7D4EE]">No Wingmen match.</li> : null}
      </ul>
      <div className="sticky bottom-0 z-20 mx-4 mt-4 border-t border-[#7EC8FF]/20 bg-[#061329]/95 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="button" disabled={busy || !chosen?.eligible} onClick={() => void assign()} className={`h-12 w-full rounded-2xl text-[16px] font-semibold disabled:opacity-40 ${deskGradient}`}>
          {busy ? "Saving…" : chosen ? `Assign ${chosen.displayName.split(" ")[0]}` : "Assign"}
        </button>
      </div>
    </PhonePage>
  );
}
