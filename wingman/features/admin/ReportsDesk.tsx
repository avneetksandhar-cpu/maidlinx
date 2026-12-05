"use client";

import { DeskHeading, deskCard, deskGradient, miamiWhen, money } from "@/features/admin/business-ui";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useEffect } from "react";

type Category = { key: string; label: string; bookings: number; collectedCents: number; currency: string };
type CurrencyBlock = {
  currency: string;
  collectedCents: number;
  refundedCents: number;
  netCents: number;
  paidBookings: number;
  categories: Category[];
};
type PaymentRow = {
  id: string;
  requestId: string;
  reference: string;
  customerName: string;
  venueName: string;
  eventName: string;
  category: string;
  categoryLabel: string;
  currency: string;
  collectedCents: number;
  status: string;
  paidAt: string;
};
type RefundRow = {
  id: string;
  requestId: string;
  reference: string;
  customerName: string;
  venueName: string;
  eventName: string;
  categoryLabel: string;
  currency: string;
  refundedCents: number;
  refundedAt: string;
};
type Report = {
  period: string;
  periodLabel: string;
  timezone: string;
  startDate: string;
  endDate: string;
  generatedAt: string;
  collectedBasis: string;
  refundBasis: string;
  feeNote: string;
  currencies: CurrencyBlock[];
  payments: PaymentRow[];
  refunds: RefundRow[];
  truncated: boolean;
};

type Drill = "collected" | "refunded" | "net" | "bookings" | "category" | "all" | "";

export function ReportsDesk() {
  const [period, setPeriod] = useState("week");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [drill, setDrill] = useState<Drill>("");
  const [category, setCategory] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const search = new URLSearchParams({ period });
    if (period === "custom") {
      if (from) search.set("from", from);
      if (to) search.set("to", to);
    }
    if (category) search.set("category", category);
    void fetch(`/api/operator/analytics?${search.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as { report?: Report; error?: string };
        if (!response.ok || !payload.report) throw new Error(payload.error || "Reports could not load.");
        if (!cancelled) setReport(payload.report);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Reports could not load.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period, from, to, category]);

  const block = report?.currencies[0];
  const maxCategory = Math.max(1, ...(block?.categories.map((row) => row.collectedCents) ?? [1]));
  const empty = report != null && report.payments.length === 0 && report.refunds.length === 0;
  const updated = useMemo(() => (report ? miamiWhen(report.generatedAt) : ""), [report]);

  function exportCsv() {
    const search = new URLSearchParams({ period, format: "csv" });
    if (period === "custom") {
      if (from) search.set("from", from);
      if (to) search.set("to", to);
    }
    if (category) search.set("category", category);
    window.location.href = `/api/operator/analytics?${search.toString()}`;
  }

  const shownPayments = report
    ? report.payments.filter((row) => !category || row.category === category)
    : [];
  const shownRefunds = report ? report.refunds.filter((row) => !category || row.categoryLabel.toLowerCase().includes(category === "nightlife" ? "night" : category)) : [];

  return (
    <div className="mx-auto w-full max-w-[760px] overflow-x-hidden px-3 pb-8 pt-4 text-white sm:px-6">
      <DeskHeading title="Reports" />
      <label className="mt-4 block">
        <span className="sr-only">Period</span>
        <select
          aria-label="Report period"
          value={period}
          onChange={(event) => {
            setPeriod(event.target.value);
            setDrill("");
            setCategory("");
          }}
          className="h-12 w-full rounded-2xl border border-[#7EC8FF]/35 bg-[#0A3E72] px-4 text-[16px] font-semibold text-white"
        >
          <option value="today">Today</option>
          <option value="week">This week</option>
          <option value="month">This month</option>
          <option value="custom">Custom dates</option>
        </select>
      </label>
      {period === "custom" ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input aria-label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-white" />
          <input aria-label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-white" />
        </div>
      ) : null}
      <p className="mt-2 text-[13px] text-[#B7D4EE]">
        {report ? `${report.periodLabel} · ${report.timezone.replace("_", " ")} · Updated ${updated}` : "Miami time"}
      </p>
      {error ? <p className="mt-3 rounded-2xl border border-[#C46B86]/50 px-4 py-3 text-[14px]">{error}</p> : null}
      {loading && !report ? <p className="mt-6 text-[#B7D4EE]">Loading reports…</p> : null}
      {report && block ? (
        <>
          {report.currencies.length > 1 ? <p className="mt-2 text-[13px] text-[#B7D4EE]">Currencies are totaled separately.</p> : null}
          {report.currencies.map((row) => (
            <div key={row.currency} className="mt-3">
              {report.currencies.length > 1 ? <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-[#9EC4E4]">{row.currency.toUpperCase()}</p> : null}
              <div className="grid grid-cols-2 gap-2">
                <Metric label="Collected" value={money(row.collectedCents, row.currency)} detail={report.collectedBasis} onClick={() => setDrill("collected")} />
                <Metric label="Refunded" value={money(row.refundedCents, row.currency)} detail={report.refundBasis} onClick={() => setDrill("refunded")} />
                <Metric label="Net collected" value={money(row.netCents, row.currency)} detail="Collected minus refunded in this period." onClick={() => setDrill("net")} />
                <Metric label="Paid bookings" value={String(row.paidBookings)} detail="Unique bookings with a successful payment." onClick={() => setDrill("bookings")} />
              </div>
            </div>
          ))}
          {empty ? <p className="mt-3 text-[14px] text-[#D5E8F8]">Real total. No payments or refunds in this period.</p> : null}
          <section className={`${deskCard} mt-4 p-4`}>
            <h2 className="text-[18px] font-bold">Breakdown</h2>
            <p className="mt-1 text-[12px] text-[#9EC4E4]">Collected payments in this period, before refunds. Real zeros stay visible.</p>
            <ul className="mt-3 space-y-3">
              {(block.categories.length ? block.categories : []).map((row) => (
                <li key={row.key}>
                  <button type="button" onClick={() => { setCategory(row.key); setDrill("category"); }} className="w-full text-left">
                    <span className="flex items-center justify-between gap-3 text-[15px]">
                      <span className="font-semibold">{row.label}</span>
                      <span>{money(row.collectedCents, row.currency)}</span>
                    </span>
                    <span className="mt-1 block text-[13px] text-[#B7D4EE]">{row.bookings} {row.bookings === 1 ? "booking" : "bookings"}</span>
                    <span className="mt-1 block h-2 overflow-hidden rounded-full bg-[#082E58]">
                      <span className="block h-full rounded-full bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0]" style={{ width: `${Math.max(row.collectedCents > 0 ? 8 : 0, (row.collectedCents / maxCategory) * 100)}%` }} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => { setCategory(""); setDrill("all"); }} className="mt-4 h-11 text-[15px] font-semibold text-[#3EC6FF]">
              View all transactions
            </button>
          </section>
          <button type="button" onClick={exportCsv} className={`mt-4 flex h-12 w-full items-center justify-center rounded-2xl text-[16px] font-semibold ${deskGradient}`}>
            Export report
          </button>
          {report.truncated ? <p className="mt-2 text-[12px] text-[#C46B86]">This period has more than 2,000 rows. Totals use the first 2,000.</p> : null}
          <p className="mt-2 text-[12px] text-[#9EC4E4]">{report.feeNote}</p>
          {drill ? (
            <section className={`${deskCard} mt-4 p-4`}>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[18px] font-bold">{drill === "refunded" ? "Refunds" : drill === "category" ? "Category" : "Transactions"}</h2>
                <button type="button" onClick={() => { setDrill(""); setCategory(""); }} className="h-11 text-[14px] font-semibold text-[#B7D4EE]">Close</button>
              </div>
              {drill !== "refunded" ? (
                <ul className="mt-3 space-y-3">
                  {shownPayments.length === 0 ? <li className="text-[14px] text-[#B7D4EE]">No paid bookings in this selection. This is a real empty result.</li> : null}
                  {shownPayments.map((row) => (
                    <li key={row.id} className="border-b border-[#7EC8FF]/15 pb-2">
                      <Link href={`/operator/bookings/${row.requestId}`} className="block">
                        <span className="flex justify-between gap-3 font-semibold"><span className="truncate">{row.customerName}</span><span>{money(row.collectedCents, row.currency)}</span></span>
                        <span className="block truncate text-[13px] text-[#B7D4EE]">{row.venueName || row.eventName} · {row.categoryLabel} · {row.reference}</span>
                        <span className="block text-[12px] text-[#9EC4E4]">{miamiWhen(row.paidAt)} · {row.status}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
              {drill === "refunded" || drill === "net" || drill === "all" ? (
                <ul className="mt-3 space-y-3">
                  {shownRefunds.length === 0 && drill === "refunded" ? <li className="text-[14px] text-[#B7D4EE]">No confirmed refunds in this period.</li> : null}
                  {shownRefunds.map((row) => (
                    <li key={row.id} className="border-b border-[#7EC8FF]/15 pb-2">
                      <Link href={`/operator/payments?q=${encodeURIComponent(row.reference)}&status=refunded`} className="block">
                        <span className="flex justify-between gap-3 font-semibold"><span className="truncate">{row.customerName}</span><span>{money(row.refundedCents, row.currency)}</span></span>
                        <span className="block text-[13px] text-[#B7D4EE]">Refund · {row.venueName || row.eventName} · {row.reference}</span>
                        <span className="block text-[12px] text-[#9EC4E4]">{miamiWhen(row.refundedAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value, detail, onClick }: { label: string; value: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${deskCard} min-h-[104px] p-3 text-left`}>
      <span className="block text-[13px] text-[#B7D4EE]">{label}</span>
      <span className="mt-1 block text-[22px] font-bold tracking-[-0.03em]">{value}</span>
      <span className="mt-1 block text-[11px] leading-4 text-[#9EC4E4]">{detail}</span>
    </button>
  );
}
