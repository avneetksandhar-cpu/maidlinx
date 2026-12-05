"use client";

import { PersonCardSkeleton, PersonPhoto, ProfileRow, StatusPill, peopleGradient, peoplePageClass } from "@/features/admin/people-ui";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { CalendarDays, ChevronLeft, Clock, LifeBuoy, Mail, Pencil, UserRound } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

type Booking = {
  id: string;
  event_name: string;
  starts_at: string | null;
  status: string;
  wingman_id?: string | null;
  wingman_name?: string | null;
};
type Support = { id: string; subject: string; status: string };
type Customer = {
  id: string;
  name: string;
  displayName: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  status: string;
  photoUrl: string | null;
  bio: string | null;
  bioSupported: boolean;
  bookings: Booking[];
  support: Support[];
};

const CLOSED = new Set(["cancelled", "refunded", "completed", "draft"]);

function isUpcoming(row: Booking) {
  if (!row.starts_at || CLOSED.has(row.status)) return false;
  const time = new Date(row.starts_at).getTime();
  return Number.isFinite(time) && time >= Date.now() - 60_000;
}

function when(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}

function BookingList({ rows, empty }: { rows: Booking[]; empty: string }) {
  if (rows.length === 0) return <p>{empty}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.id}>
          <Link href={`/operator/bookings/${row.id}`} className="font-semibold text-[#8FD0FF]">
            {row.event_name}
          </Link>
          <span className="block text-[12px] text-[#B7D4EE]">
            {when(row.starts_at)} {String(row.status).replace(/_/g, " ")}
          </span>
          {row.wingman_id ? (
            <Link href={`/operator/wingmen/${row.wingman_id}`} className="text-[13px] font-semibold text-white">
              Wingman: {row.wingman_name || "View profile"}
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<"about" | "contact" | "upcoming" | "past" | "support" | null>(null);

  function load() {
    void fetch(`/api/operator/users?id=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as { user?: Customer; error?: string };
        if (!response.ok || !payload.user) throw new Error(payload.error || "That profile is unavailable.");
        setCustomer(payload.user);
        setError("");
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "That profile is unavailable."));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useLiveCatalog(load);

  const name = customer ? customer.fullName || customer.displayName || customer.name : "";
  const upcoming = customer?.bookings.filter(isUpcoming) ?? [];
  const past = customer?.bookings.filter((row) => !isUpcoming(row)) ?? [];

  return (
    <main data-people-screen="profile" className={peoplePageClass}>
      <div className="mx-auto w-full max-w-[560px]">
        <Link href="/operator/users" className="inline-flex min-h-11 items-center gap-1 text-[16px] font-medium text-white">
          <ChevronLeft className="h-5 w-5" aria-hidden />
          Customers
        </Link>
        {error ? <p className="mt-4 text-[14px] text-[#F3B4C4]">{error}</p> : null}
        {!customer && !error ? <div className="mt-4"><PersonCardSkeleton /></div> : null}
        {customer ? (
          <>
            <PersonPhoto name={name} photoUrl={customer.photoUrl} profileId={customer.id} className="mt-3 aspect-[4/5] w-full max-h-[420px]" />
            <h1 className="mt-4 text-[32px] font-bold tracking-[-0.03em]">{name}</h1>
            <div className="mt-2 flex flex-wrap gap-2">
              <StatusPill label="Customer" tone="blue" />
              <StatusPill label={customer.status} tone={customer.status === "Active" ? "green" : "pink"} />
            </div>
            <Link href={`/operator/users/${customer.id}/edit`} className={`mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold ${peopleGradient}`}>
              <Pencil className="h-4 w-4" aria-hidden />
              Edit profile
            </Link>
            <div className="mt-4 overflow-hidden rounded-[24px] border border-[#7EC8FF]/30 bg-[#0B4C86]/75">
              {customer.bioSupported ? (
                <ProfileRow icon={<UserRound className="h-4 w-4" aria-hidden />} title="About" subtitle={customer.bio?.trim() || "No bio on file"} open={open === "about"} onToggle={() => setOpen(open === "about" ? null : "about")}>
                  <p>{customer.bio?.trim() || "No bio on file."}</p>
                </ProfileRow>
              ) : null}
              <ProfileRow icon={<Mail className="h-4 w-4" aria-hidden />} title="Contact" subtitle={customer.phone || customer.email} open={open === "contact"} onToggle={() => setOpen(open === "contact" ? null : "contact")}>
                <p>{name}</p>
                <p>{customer.phone || "No phone on file"}</p>
                <p>{customer.email}</p>
              </ProfileRow>
              <ProfileRow icon={<CalendarDays className="h-4 w-4" aria-hidden />} title="Upcoming bookings" subtitle={upcoming.length ? `${upcoming.length} upcoming` : "No upcoming bookings"} open={open === "upcoming"} onToggle={() => setOpen(open === "upcoming" ? null : "upcoming")}>
                <BookingList rows={upcoming} empty="No upcoming bookings." />
              </ProfileRow>
              <ProfileRow icon={<Clock className="h-4 w-4" aria-hidden />} title="Past bookings" subtitle={past.length ? `${past.length} past` : "No past bookings"} open={open === "past"} onToggle={() => setOpen(open === "past" ? null : "past")}>
                <BookingList rows={past} empty="No past bookings." />
              </ProfileRow>
              <ProfileRow icon={<LifeBuoy className="h-4 w-4" aria-hidden />} title="Support" subtitle={customer.support.length ? `${customer.support.length} cases` : "No support cases"} open={open === "support"} onToggle={() => setOpen(open === "support" ? null : "support")}>
                {customer.support.length === 0 ? <p>No support cases for this customer.</p> : null}
                <ul className="space-y-2">
                  {customer.support.map((row) => (
                    <li key={row.id}>
                      <Link href="/operator/support" className="font-semibold text-[#8FD0FF]">
                        {row.subject}
                      </Link>
                      <span className="block text-[12px] text-[#B7D4EE]">{row.status}</span>
                    </li>
                  ))}
                </ul>
              </ProfileRow>
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
