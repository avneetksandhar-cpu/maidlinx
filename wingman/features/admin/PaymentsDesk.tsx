"use client";

import { DeskHeading, DeskSearch, StatusPill, deskCard, deskGradient, miamiWhen, money } from "@/features/admin/business-ui";
import { PersonPhoto } from "@/features/admin/people-ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type Row = {
  id: string;
  requestId: string;
  reference: string;
  amountCents: number;
  currency: string;
  status: string;
  bucket: "paid" | "pending" | "failed" | "refunded";
  bookingStatus: string;
  paidAt: string | null;
  startsAt: string | null;
  eventName: string;
  venueName: string;
  listingPhoto: string | null;
  customerName: string;
  customerId: string;
  customerPhoto: string | null;
  testFixture: boolean;
};

type Summary = { currency: string; collectedCents: number; refundedCents: number; netCents: number; paidBookings: number };

const CHIPS = [
  { key: "all", label: "All" },
  { key: "paid", label: "Paid" },
  { key: "refunded", label: "Refunded" },
];

const MORE = [
  { key: "pending", label: "Pending" },
  { key: "failed", label: "Failed" },
  { key: "test", label: "Test" },
];

const RANGES = [
  { key: "all", label: "All dates" },
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
];

export function PaymentsDesk() {
  const params = useSearchParams();
  const router = useRouter();
  const status = params.get("status") || "all";
  const range = params.get("range") || "all";
  const query = params.get("q") || "";
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const [rows, setRows] = useState<Row[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [summary, setSummary] = useState<Summary[]>([]);
  const [feeNote, setFeeNote] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [draft, setDraft] = useState(query);

  const replace = useCallback(
    (patch: Record<string, string>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (!value) next.delete(key);
        else next.set(key, value);
      }
      router.replace(`/operator/payments?${next.toString()}`, { scroll: false });
    },
    [params, router],
  );

  const load = useCallback(
    async (nextOffset: number, append: boolean) => {
      setLoading(true);
      setError("");
      const search = new URLSearchParams(params.toString());
      search.set("offset", String(nextOffset));
      try {
        const response = await fetch(`/api/operator/payments?${search.toString()}`, { cache: "no-store" });
        const payload = (await response.json()) as { payments?: Row[]; hasMore?: boolean; summary?: Summary[]; feeNote?: string; error?: string };
        if (!response.ok) throw new Error(payload.error || "Payments are unavailable.");
        setRows((current) => (append ? [...current, ...(payload.payments ?? [])] : payload.payments ?? []));
        setHasMore(Boolean(payload.hasMore));
        setOffset(nextOffset);
        setSummary(payload.summary ?? []);
        setFeeNote(payload.feeNote || "");
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Payments are unavailable.");
      } finally {
        setLoading(false);
      }
    },
    [params],
  );

  useEffect(() => {
    setDraft(query);
    void load(0, false);
  }, [load, query]);

  useEffect(() => {
    if (loading || !rows) return;
    const y = Number(sessionStorage.getItem("payments-scroll") || 0);
    if (y <= 0) return;
    sessionStorage.removeItem("payments-scroll");
    const restore = () => window.scrollTo(0, y);
    restore();
    const frame = window.requestAnimationFrame(restore);
    const timer = window.setTimeout(restore, 60);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [loading, rows]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (draft !== query) replace({ q: draft.trim() });
    }, 250);
    return () => window.clearTimeout(handle);
  }, [draft, query, replace]);

  function openPayment(id: string) {
    sessionStorage.setItem("payments-scroll", String(window.scrollY));
    const back = params.toString();
    router.push(`/operator/payments/${id}${back ? `?back=${encodeURIComponent(back)}` : ""}`);
  }

  return (
    <div className="mx-auto w-full max-w-[760px] overflow-x-hidden px-3 pb-8 pt-4 text-white sm:px-6">
      <DeskHeading title="Payments" />
      <DeskSearch value={draft} onChange={setDraft} label="Search payments" placeholder="Search payments" />
      <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Payment status">
        {CHIPS.map((chip) => {
          const on = status === chip.key;
          return (
            <button key={chip.key} type="button" role="tab" aria-selected={on} onClick={() => replace({ status: chip.key === "all" ? "" : chip.key })} className={`inline-flex h-11 items-center rounded-full px-4 text-[14px] font-semibold ${on ? deskGradient : "border border-[#7EC8FF]/35 bg-[#082E58] text-white"}`}>
              {chip.label}
            </button>
          );
        })}
        <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)} className={`inline-flex h-11 items-center rounded-full px-4 text-[14px] font-semibold ${MORE.some((item) => item.key === status) ? deskGradient : "border border-[#7EC8FF]/35 bg-[#082E58] text-white"}`}>
          {MORE.find((item) => item.key === status)?.label ?? "More"}
        </button>
      </div>
      {moreOpen ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {MORE.map((chip) => (
            <button key={chip.key} type="button" onClick={() => { setMoreOpen(false); replace({ status: chip.key }); }} className="inline-flex h-11 items-center rounded-full border border-[#7EC8FF]/35 px-4 text-[14px] font-semibold text-[#D5E8F8]">
              {chip.label}
            </button>
          ))}
        </div>
      ) : null}
      <label className="mt-3 block text-[13px] text-[#B7D4EE]">
        Payment date
        <select aria-label="Payment date" value={range} onChange={(event) => replace({ range: event.target.value === "all" ? "" : event.target.value })} className="mt-1 h-12 w-full rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-[15px] text-white">
          {RANGES.map((item) => (
            <option key={item.key} value={item.key}>{item.label}</option>
          ))}
          <option value="custom">Custom dates</option>
        </select>
      </label>
      {range === "custom" ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input aria-label="From date" type="date" value={from} onChange={(event) => replace({ from: event.target.value, range: "custom" })} className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-white" />
          <input aria-label="To date" type="date" value={to} onChange={(event) => replace({ to: event.target.value, range: "custom" })} className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-white" />
        </div>
      ) : null}
      {summary.length > 0 ? (
        <div className="mt-3 space-y-1 text-[13px] leading-5 text-[#B7D4EE]">
          {summary.map((row) => (
            <p key={row.currency}>
              Collected {money(row.collectedCents, row.currency)} · Refunded {money(row.refundedCents, row.currency)} · Net {money(row.netCents, row.currency)} · {row.currency.toUpperCase()}
            </p>
          ))}
          <p>{feeNote}</p>
        </div>
      ) : null}
      {error ? <p className="mt-3 rounded-2xl border border-[#C46B86]/50 bg-[#3A1A28] px-4 py-3 text-[14px]">{error}</p> : null}
      {loading && rows.length === 0 ? <p className="mt-6 text-[15px] text-[#B7D4EE]">Loading payments…</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <div className={`${deskCard} mt-4 p-5`}>
          <p className="text-[18px] font-semibold">No payments match</p>
          <p className="mt-1 text-[14px] text-[#B7D4EE]">Paid, pending, failed, and refunded charges from real bookings show up here.</p>
        </div>
      ) : null}
      <ul className="mt-4 space-y-3">
        {rows.map((row) => (
          <li key={row.id}>
            <article className={`${deskCard} p-3`}>
              <div className="flex gap-3">
                <div className="relative h-[92px] w-[92px] shrink-0">
                  {row.listingPhoto ? (
                    <img src={row.listingPhoto} alt="" className="h-full w-full rounded-2xl object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center rounded-2xl bg-[#123A62] text-[12px] text-[#9EC4E4]">No photo</div>
                  )}
                  <span className="absolute -bottom-2 -left-1 h-11 w-11 overflow-hidden rounded-full border-2 border-[#0B4C86]">
                    <PersonPhoto name={row.customerName} photoUrl={row.customerPhoto} profileId={row.customerId} className="h-11 w-11" rounded="rounded-full" />
                  </span>
                </div>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="truncate text-[18px] font-bold">{row.customerName}</p>
                  <p className="truncate text-[14px] text-[#B7D4EE]">{row.venueName || row.eventName}</p>
                  {row.testFixture ? <p className="text-[12px] text-[#C46B86]">Test fixture</p> : null}
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3">
                <p className="text-[26px] font-bold tracking-[-0.03em]">{money(row.amountCents, row.currency)} <span className="text-[14px] font-semibold text-[#B7D4EE]">{row.currency.toUpperCase()}</span></p>
                <StatusPill tone={row.bucket}>{row.bucket}</StatusPill>
              </div>
              <p className="mt-1 text-[13px] text-[#B7D4EE]">Booking {miamiWhen(row.startsAt)} · Payment {miamiWhen(row.paidAt)}</p>
              <p className="text-[12px] text-[#9EC4E4]">Booking status {row.bookingStatus.replace(/_/g, " ")} · {row.reference}</p>
              <button type="button" onClick={() => openPayment(row.id)} className={`mt-3 flex h-12 w-full items-center justify-center rounded-2xl text-[16px] font-semibold ${deskGradient}`}>
                View payment
              </button>
            </article>
          </li>
        ))}
      </ul>
      {hasMore ? (
        <button type="button" disabled={loading} onClick={() => void load(offset + 12, true)} className="mt-4 flex h-12 w-full items-center justify-center rounded-2xl border border-[#7EC8FF]/35 text-[15px] font-semibold">
          {loading ? "Loading…" : "Load more"}
        </button>
      ) : null}
      <p className="mt-4 text-[12px] text-[#9EC4E4]">
        <Link href="/operator/bookings" className="underline">Bookings</Link> stay separate from payment status.
      </p>
    </div>
  );
}
