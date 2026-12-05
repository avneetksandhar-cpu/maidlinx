"use client";

import { AddBookingModal } from "@/components/operator/AddBookingModal";
import { deskCard, deskGradient, deskInput, miamiWhen, money } from "@/features/admin/business-ui";
import { PhoneEmpty, PhoneNotice, PhonePage } from "@/features/admin/phone-ui";
import { bookingStatusLabel } from "@/lib/bookings/admin";
import { SlidersHorizontal, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Row = {
  id: string;
  status: string;
  starts_at: string;
  group_size: number;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_photo_url?: string | null;
  assigned_wingman_id?: string | null;
  assigned_name?: string | null;
  wingman_name?: string;
  wingman_profile_id?: string | null;
  wingman_photo_url?: string | null;
  event_name?: string;
  venue_name?: string | null;
  photo_url?: string | null;
  total_cents: number | null;
  amount_cents?: number | null;
  currency?: string | null;
  payment_status: string | null;
  pass_code?: string | null;
};

const STATUS_OPTIONS: Array<[string, string]> = [
  ["", "Any booking status"],
  ["pending_requests", "Pending requests"],
  ["payment_pending", "Awaiting payment"],
  ["awaiting_wingman_assignment", "Needs Wingman"],
  ["wingman_assigned", "Wingman assigned"],
  ["confirmed", "Confirmed"],
  ["completed", "Completed"],
  ["cancelled", "Canceled"],
  ["refunded", "Refunded"],
];

const PAYMENT_OPTIONS: Array<[string, string]> = [
  ["", "Any payment"],
  ["paid", "Paid"],
  ["unpaid", "Unpaid"],
  ["failed", "Failed"],
  ["refunded", "Refunded"],
];

const WHEN = [
  { key: "today", label: "Today" },
  { key: "upcoming", label: "Upcoming" },
  { key: "past", label: "Past" },
] as const;

function photoSrc(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw || raw.startsWith("data:")) return "";
  if (raw.startsWith("https://") || raw.startsWith("http://") || raw.startsWith("/")) return raw;
  return "";
}

function paymentText(status: string | null): string {
  if (status === "paid") return "Paid";
  if (status === "failed" || status === "payment_failed") return "Failed";
  if (status === "partially_refunded") return "Partial refund";
  if (status === "refunded") return "Refunded";
  if (!status) return "Unpaid";
  return status.replace(/_/g, " ");
}

function paymentClass(status: string | null): string {
  if (status === "paid") return "bg-[#1E8A4A] text-white";
  if (status === "failed" || status === "payment_failed") return "bg-[#9B3A4A] text-white";
  if (status === "refunded" || status === "partially_refunded") return "bg-[#C46B86] text-white";
  return "bg-[#123A62] text-[#D5E8F8]";
}

function bookingClass(status: string): string {
  if (status === "confirmed" || status === "completed" || status === "wingman_assigned") return "bg-[#1E8A4A] text-white";
  if (status === "cancelled" || status === "refunded") return "bg-[#C46B86] text-white";
  if (status === "payment_pending") return "bg-[#C9A15B] text-[#1A1204]";
  return "bg-[#123A62] text-white";
}

function Face({ name, src, profileId }: { name: string; src: string; profileId?: string | null }) {
  const [failed, setFailed] = useState(false);
  const show = Boolean(src) && !failed;
  return (
    <span data-profile-id={profileId || undefined} className="relative block h-11 w-11 overflow-hidden rounded-full bg-[#123A62]">
      {show ? (
        <img src={src} alt="" className="h-full w-full object-cover object-[center_18%]" onError={() => setFailed(true)} />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-[#9EC4E4]">
          <UserRound className="h-5 w-5" aria-hidden />
          <span className="sr-only">{name}</span>
        </span>
      )}
    </span>
  );
}

export function BookingsDesk() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [when, setWhen] = useState<"today" | "upcoming" | "past">("upcoming");
  const [payment, setPayment] = useState("");
  const [assignment, setAssignment] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const loadedQuery = useRef<string | null>(null);

  function listQuery(next: Partial<{ status: string; from: string; to: string; payment: string; q: string; when: string; assignment: string }>) {
    const params = new URLSearchParams();
    const q = (next.q ?? query).trim();
    const nextWhen = next.when ?? when;
    const nextStatus = next.status ?? status;
    const nextPayment = next.payment ?? payment;
    const nextAssignment = next.assignment ?? assignment;
    const nextFrom = next.from ?? from;
    const nextTo = next.to ?? to;
    if (q) params.set("q", q);
    if (nextWhen) params.set("when", nextWhen);
    if (nextStatus) params.set("status", nextStatus);
    if (nextPayment) params.set("payment", nextPayment);
    if (nextAssignment) params.set("assignment", nextAssignment);
    if (nextFrom) params.set("from", nextFrom);
    if (nextTo) params.set("to", nextTo);
    return params;
  }

  async function load(next: Partial<{ status: string; from: string; to: string; payment: string; q: string; offset: number; when: string; assignment: string }> = {}) {
    const params = listQuery(next);
    params.set("limit", "12");
    const offset = next.offset ?? 0;
    if (offset > 0) params.set("offset", String(offset));
    const response = await fetch(`/api/operator/bookings?${params.toString()}`, { cache: "no-store" });
    const payload = (await response.json()) as { bookings?: Row[]; hasMore?: boolean; error?: string };
    if (!response.ok) {
      setError("Bookings are unavailable.");
      setRows((current) => current ?? []);
      return;
    }
    setError("");
    setRows((current) => (offset > 0 ? [...(current ?? []), ...(payload.bookings ?? [])] : (payload.bookings ?? [])));
    setHasMore(Boolean(payload.hasMore));
    const visible = listQuery(next);
    window.history.replaceState(null, "", visible.toString() ? `/operator/bookings?${visible.toString()}` : "/operator/bookings");
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQuery = params.get("q") ?? "";
    const initialStatus = params.get("status") ?? "";
    const initialFrom = params.get("from") ?? "";
    const initialTo = params.get("to") ?? "";
    const initialWhen = params.get("when");
    const initialPayment = params.get("payment") ?? "";
    const initialAssignment = params.get("assignment") ?? "";
    const whenValue = initialWhen === "today" || initialWhen === "upcoming" || initialWhen === "past" ? initialWhen : "upcoming";
    setQuery(initialQuery);
    setStatus(initialStatus);
    setFrom(initialFrom);
    setTo(initialTo);
    setWhen(whenValue);
    setPayment(initialPayment);
    setAssignment(initialAssignment === "needs" || initialAssignment === "assigned" ? initialAssignment : "");
    if (params.get("add") === "1" || params.get("create") === "1") setAdding(true);
    loadedQuery.current = initialQuery;
    void load({
      status: initialStatus,
      from: initialFrom,
      to: initialTo,
      payment: initialPayment,
      q: initialQuery,
      when: whenValue,
      assignment: initialAssignment,
    }).catch(() => setError("Bookings are unavailable."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!rows) return;
    const y = Number(sessionStorage.getItem("bookings-scroll") || "0");
    if (y <= 0) return;
    sessionStorage.removeItem("bookings-scroll");
    const restore = () => window.scrollTo(0, y);
    restore();
    const frame = window.requestAnimationFrame(restore);
    const timer = window.setTimeout(restore, 60);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [rows]);

  useEffect(() => {
    if (loadedQuery.current === null || loadedQuery.current === query) return;
    const handle = window.setTimeout(() => {
      loadedQuery.current = query;
      void load({ q: query, offset: 0 });
    }, 250);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  function remember() {
    sessionStorage.setItem("bookings-scroll", String(window.scrollY));
  }

  return (
    <PhonePage>
      <div className="flex items-center justify-between gap-3 px-4 pt-2">
        <h1 className="text-[32px] font-bold tracking-[-0.03em] text-white">Bookings</h1>
        <button type="button" onClick={() => setAdding(true)} className={`inline-flex h-11 shrink-0 items-center rounded-full px-4 text-[15px] font-semibold ${deskGradient}`}>
          + Add
        </button>
      </div>

      <label className="relative mx-4 mt-3 block">
        <span className="sr-only">Search guest or venue.</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search guest or venue."
          aria-label="Search guest or venue."
          className={deskInput}
        />
      </label>

      <div className="mt-3 flex items-center gap-2 px-4">
        <div className="flex min-w-0 flex-1 gap-2" role="group" aria-label="Booking time">
          {WHEN.map((option) => {
            const on = when === option.key;
            return (
              <button
                key={option.key}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setWhen(option.key);
                  void load({ when: option.key, offset: 0 });
                }}
                className={`h-11 flex-1 rounded-full text-[14px] font-semibold ${on ? deskGradient : "border border-[#7EC8FF]/35 bg-[#082E58] text-white"}`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label="Filters"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(true)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] text-white"
        >
          <SlidersHorizontal className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <PhoneNotice tone="error">{error}</PhoneNotice>
      {rows && rows.length === 0 && !error ? <PhoneEmpty title="No bookings" body="Nothing matches this search or these filters." /> : null}
      {rows == null && !error ? <p className="px-4 pt-6 text-[15px] text-[#B7D4EE]">Loading bookings…</p> : null}

      <ul className="mt-4 min-w-0 space-y-4 px-4 pb-8">
        {(rows ?? []).map((row) => {
          const place = row.venue_name || row.event_name || "Miami";
          const photo = photoSrc(row.photo_url);
          const assignedName = (row.assigned_name || "").trim();
          const needs = !assignedName && ["paid", "awaiting_wingman_assignment", "confirmed", "wingman_assigned"].includes(row.status);
          const total = row.total_cents ?? row.amount_cents;
          const href = `/operator/bookings/${row.id}?from=${encodeURIComponent(`/operator/bookings${window.location.search}`)}`;
          return (
            <li key={row.id}>
              <article className={`overflow-hidden ${deskCard}`}>
                <div className="h-40 bg-[#123A62]">
                  {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : null}
                </div>
                <div className="space-y-3 p-4">
                  <p className="truncate text-[22px] font-bold text-white">{place}</p>
                  <div className="flex items-center gap-3">
                    <Face name={row.customer_name || "Guest"} src={row.customer_photo_url || ""} profileId={row.customer_id} />
                    <p className="min-w-0 flex-1 truncate text-[16px] font-semibold">{row.customer_name || "Guest"}</p>
                    <span className={`inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-semibold ${bookingClass(row.status)}`}>
                      {bookingStatusLabel(row.status)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-[#D5E8F8]">
                    <p>
                      {miamiWhen(row.starts_at)} · {row.group_size} {row.group_size === 1 ? "guest" : "guests"} · {total == null ? "No total" : money(total, row.currency || "usd")}
                    </p>
                    <span className={`inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[12px] font-semibold ${paymentClass(row.payment_status)}`}>
                      {paymentText(row.payment_status)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    {assignedName ? (
                      <span className="flex min-w-0 items-center gap-2 text-[14px] text-white">
                        <Face name={assignedName} src={row.wingman_photo_url || ""} profileId={row.wingman_profile_id} />
                        <span className="truncate">{assignedName} assigned</span>
                      </span>
                    ) : needs ? (
                      <span className="inline-flex h-8 items-center rounded-full bg-[#C46B86] px-3 text-[13px] font-semibold text-white">Needs a Wingman</span>
                    ) : (
                      <span className="text-[13px] text-[#9EC4E4]">No Wingman</span>
                    )}
                    <Link href={href} onClick={remember} className={`inline-flex h-11 items-center rounded-full px-4 text-[14px] font-semibold ${deskGradient}`}>
                      Open booking
                    </Link>
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ul>

      {hasMore ? (
        <div className="px-4 pb-8">
          <button type="button" onClick={() => void load({ offset: rows?.length ?? 0 })} className="h-12 w-full rounded-2xl border border-[#7EC8FF]/35 text-[15px] font-semibold text-white">
            Load more
          </button>
        </div>
      ) : null}

      {filtersOpen ? (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60" role="dialog" aria-modal="true" aria-label="Booking filters">
          <form
            className="max-h-[85dvh] w-full space-y-3 overflow-y-auto rounded-t-3xl border border-[#7EC8FF]/30 bg-[#082E58] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            onSubmit={(event) => {
              event.preventDefault();
              setFiltersOpen(false);
              void load({ offset: 0 });
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[20px] font-semibold">Filters</h2>
              <button type="button" onClick={() => setFiltersOpen(false)} className="h-11 px-2 text-[15px] text-[#D5E8F8]">
                Close
              </button>
            </div>
            <label className="block text-[13px] text-[#D5E8F8]">
              Booking status
              <select value={status} onChange={(event) => setStatus(event.target.value)} className={`${deskInput} mt-1`}>
                {STATUS_OPTIONS.map(([value, label]) => (
                  <option key={value || "any"} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[13px] text-[#D5E8F8]">
              Payment status
              <select value={payment} onChange={(event) => setPayment(event.target.value)} className={`${deskInput} mt-1`}>
                {PAYMENT_OPTIONS.map(([value, label]) => (
                  <option key={value || "any-pay"} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[13px] text-[#D5E8F8]">
              Assignment
              <select value={assignment} onChange={(event) => setAssignment(event.target.value)} className={`${deskInput} mt-1`}>
                <option value="">Any assignment</option>
                <option value="needs">Needs a Wingman</option>
                <option value="assigned">Wingman assigned</option>
              </select>
            </label>
            <label className="block text-[13px] text-[#D5E8F8]">
              From
              <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className={`${deskInput} mt-1`} />
            </label>
            <label className="block text-[13px] text-[#D5E8F8]">
              To
              <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className={`${deskInput} mt-1`} />
            </label>
            <button type="submit" className={`h-12 w-full rounded-2xl text-[16px] font-semibold ${deskGradient}`}>
              Apply filters
            </button>
          </form>
        </div>
      ) : null}

      {adding ? (
        <AddBookingModal
          onClose={() => setAdding(false)}
          onCreated={() => {
            void load({ offset: 0 });
          }}
        />
      ) : null}
    </PhonePage>
  );
}
