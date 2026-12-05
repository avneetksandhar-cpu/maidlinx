"use client";

import { WingmanChecks } from "@/features/admin/WingmanChecks";
import { PersonCardSkeleton, PersonPhoto, ProfileRow, StatusPill, peopleGradient, peoplePageClass } from "@/features/admin/people-ui";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { recordFormFromRow } from "@/lib/operator/host-record";
import { CalendarDays, ChevronLeft, Clock, Mail, Pencil, Shield, UserRound } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { availabilityLine, pendingApproval, wingmanStatus, type Wingman } from "@/features/admin/wingman-model";

type Assigned = {
  id: string;
  event_name?: string;
  starts_at?: string | null;
  status?: string;
  customer_id?: string;
  customer_name?: string | null;
};

export default function WingmanProfilePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [row, setRow] = useState<Wingman | null>(null);
  const [bookings, setBookings] = useState<Assigned[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<"about" | "contact" | "availability" | "bookings" | "approval" | null>(null);

  function load() {
    void fetch("/api/operator/wingmen", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("That profile is unavailable.");
        return response.json() as Promise<{ wingmen: Wingman[] }>;
      })
      .then((payload) => {
        const found = (payload.wingmen ?? []).find((item) => item.id === id) ?? null;
        if (!found) throw new Error("That profile is unavailable.");
        setRow(found);
        setError("");
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "That profile is unavailable."));
    void fetch(`/api/operator/bookings?assigned=${encodeURIComponent(id)}&limit=12`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { bookings?: Assigned[] }) : { bookings: [] }))
      .then((payload) => setBookings(payload.bookings ?? []))
      .catch(() => setBookings([]));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useLiveCatalog(load);

  const status = row ? wingmanStatus(row) : null;
  const checks = row
    ? recordFormFromRow({
        identityStatus: row.identity_status,
        ageVerified: row.age_verified,
        background: row.background_check_status,
        interview: row.interview_status,
        training: row.training_status,
        agreementSigned: row.agreement_signed,
        adminApproved: row.admin_approved,
        weekdays: row.availability_weekdays ?? [],
        startMinute: row.availability_start,
        endMinute: row.availability_end,
      })
    : null;

  return (
    <main data-people-screen="profile" className={peoplePageClass}>
      <div className="mx-auto w-full max-w-[560px]">
        <Link href="/operator/wingmen" className="inline-flex min-h-11 items-center gap-1 text-[16px] font-medium text-white">
          <ChevronLeft className="h-5 w-5" aria-hidden />
          Wingmen
        </Link>
        {error ? <p className="mt-4 text-[14px] text-[#F3B4C4]">{error}</p> : null}
        {!row && !error ? <div className="mt-4"><PersonCardSkeleton /></div> : null}
        {row && status && checks ? (
          <>
            <PersonPhoto name={row.display_name} photoUrl={row.photo_url} profileId={row.id} className="mt-3 aspect-[4/5] w-full max-h-[420px]" />
            <h1 className="mt-4 text-[32px] font-bold tracking-[-0.03em]">{row.display_name}</h1>
            <div className="mt-2 flex flex-wrap gap-2">
              <StatusPill label="Wingman" tone="blue" />
              <StatusPill label={status.label} tone={status.tone === "green" ? "green" : status.tone === "amber" ? "amber" : "pink"} />
              {pendingApproval(row) && status.label === "Available" ? <StatusPill label="Pending review" tone="pink" /> : null}
            </div>
            <Link href={`/operator/wingmen/${row.id}/edit`} className={`mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold ${peopleGradient}`}>
              <Pencil className="h-4 w-4" aria-hidden />
              Edit profile
            </Link>
            {note ? <p className="mt-3 text-[13px] text-[#B7D4EE]">{note}</p> : null}
            <div className="mt-4 overflow-hidden rounded-[24px] border border-[#7EC8FF]/30 bg-[#0B4C86]/75">
              <ProfileRow icon={<UserRound className="h-4 w-4" />} title="About" subtitle={row.biography?.trim() || "No bio on file"} open={open === "about"} onToggle={() => setOpen(open === "about" ? null : "about")}>
                <p>{row.biography?.trim() || "No bio on file."}</p>
              </ProfileRow>
              <ProfileRow icon={<Mail className="h-4 w-4" />} title="Contact" subtitle={row.account_phone || row.account_email || "No contact on file"} open={open === "contact"} onToggle={() => setOpen(open === "contact" ? null : "contact")}>
                <p>{row.account_phone || "No phone on file"}</p>
                <p>{row.account_email || "No account email"}</p>
              </ProfileRow>
              <ProfileRow icon={<Clock className="h-4 w-4" />} title="Availability" subtitle={availabilityLine(row)} open={open === "availability"} onToggle={() => setOpen(open === "availability" ? null : "availability")}>
                <p className="mb-2 text-[13px] text-[#B7D4EE]">Availability is the schedule. It does not approve this Wingman.</p>
                <WingmanChecks key={`avail-${row.availability_start}-${(row.availability_weekdays ?? []).join(",")}`} wingmanId={row.id} show="availability" onSaved={(text) => { setNote(text); load(); }} initial={checks} />
              </ProfileRow>
              <ProfileRow icon={<CalendarDays className="h-4 w-4" />} title="Assigned bookings" subtitle={bookings.length ? `${bookings.length} shown` : `${row.upcoming_bookings} upcoming`} open={open === "bookings"} onToggle={() => setOpen(open === "bookings" ? null : "bookings")}>
                {bookings.length === 0 ? <p>No assigned bookings on file.</p> : null}
                <ul className="space-y-3">
                  {bookings.map((booking) => (
                    <li key={booking.id}>
                      <Link href={`/operator/bookings/${booking.id}`} className="font-semibold text-[#8FD0FF]">
                        {booking.event_name || "Booking"}
                      </Link>
                      <span className="block text-[12px] text-[#B7D4EE]">{String(booking.status ?? "").replace(/_/g, " ")}</span>
                      {booking.customer_id ? (
                        <Link href={`/operator/users/${booking.customer_id}`} className="text-[13px] font-semibold text-white">
                          Customer: {booking.customer_name || "View profile"}
                        </Link>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </ProfileRow>
              <ProfileRow icon={<Shield className="h-4 w-4" />} title="Approval" subtitle={row.admin_approved ? "Approved" : "Pending review"} open={open === "approval"} onToggle={() => setOpen(open === "approval" ? null : "approval")}>
                <p className="mb-2 text-[13px] text-[#B7D4EE]">Approval is separate from availability. Saving a check does not change the name or photo.</p>
                <WingmanChecks key={`approval-${row.admin_approved}-${row.identity_status}`} wingmanId={row.id} show="approval" onSaved={(text) => { setNote(text); load(); }} initial={checks} />
              </ProfileRow>
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
