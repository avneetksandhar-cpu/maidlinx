"use client";

import { DeskHeading, Notice, StatusPill, deskCard, deskGradient, deskInput, miamiWhen, money } from "@/features/admin/business-ui";
import { PersonPhoto } from "@/features/admin/people-ui";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type Payment = {
  id: string;
  requestId: string;
  reference: string;
  amountCents: number;
  refundedCents: number;
  remainingCents: number;
  currency: string;
  status: string;
  bookingStatus: string;
  paidAt: string | null;
  startsAt: string | null;
  guestCount: number | null;
  eventName: string;
  venueName: string;
  listingPhoto: string | null;
  customerName: string;
  customerId: string;
  customerPhoto: string | null;
  receiptUrl: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  processorReference: string | null;
  canRefund: boolean;
  refundBlockedReason: string | null;
  failureMessage: string | null;
  partialEffect: string;
  fullEffect: string;
  activity: Array<{ kind: string; detail: string; amountCents: number | null; at: string | null }>;
};

export function PaymentDetail({ id }: { id: string }) {
  const params = useSearchParams();
  const back = params.get("back") || "";
  const listHref = `/operator/payments${back ? `?${back}` : ""}`;
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<"full" | "partial">("full");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [activityOpen, setActivityOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [receiptNote, setReceiptNote] = useState("");

  const load = useCallback(async () => {
    setError("");
    const response = await fetch(`/api/operator/payments/${id}`, { cache: "no-store" });
    const payload = (await response.json()) as { payment?: Payment; error?: string };
    if (!response.ok || !payload.payment) {
      setError(payload.error || "This payment is unavailable.");
      return;
    }
    setPayment(payload.payment);
    setAmount((payload.payment.remainingCents / 100).toFixed(2));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const tone = payment?.status === "paid" ? "paid" : payment?.status === "refunded" || payment?.status === "partially_refunded" ? "refunded" : payment?.status === "failed" || payment?.status === "payment_failed" ? "failed" : "pending";
  const refundCents = payment ? (kind === "full" ? payment.remainingCents : Math.round(Number(amount) * 100)) : 0;

  async function confirmRefund() {
    if (!payment || busy) return;
    if (reason.trim().length < 3) {
      setNotice("Add a reason before the refund is sent.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/operator/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: kind === "full" ? "refund_full" : "refund_partial",
          requestId: payment.requestId,
          amountCents: refundCents,
          reason: reason.trim(),
        }),
      });
      const payload = (await response.json()) as { error?: string; refundStatus?: string; duplicate?: boolean };
      if (!response.ok) {
        setNotice(payload.error || "Stripe did not complete this refund. The form is still here.");
        return;
      }
      if (payload.refundStatus === "pending") {
        setNotice("Stripe accepted the refund and it is still processing. This stays Paid until Stripe confirms it.");
      } else if (payload.duplicate) {
        setNotice("This refund was already submitted. It was not sent twice.");
      } else {
        setNotice(kind === "full" ? "Stripe confirmed the refund." : "Stripe confirmed the partial refund. The booking was not cancelled.");
      }
      setReview(false);
      await load();
    } catch {
      setNotice("Stripe did not complete this refund. The form is still here.");
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setNotice("");
    const response = await fetch(`/api/operator/payments/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "refresh" }),
    });
    const payload = (await response.json()) as { error?: string; payment?: Payment; processorStatus?: string };
    if (!response.ok || !payload.payment) {
      setNotice(payload.error || "Status could not be refreshed.");
      return;
    }
    setPayment(payload.payment);
    setNotice(payload.processorStatus ? `Processor status: ${payload.processorStatus}.` : "Status refreshed.");
  }

  return (
    <div className="mx-auto w-full max-w-[760px] overflow-x-hidden px-3 pb-28 pt-3 text-white sm:px-6">
      <Link href={listHref} className="inline-flex h-11 items-center gap-1 text-[15px] font-semibold text-[#D5E8F8]">
        <ChevronLeft className="h-5 w-5" aria-hidden /> Payments
      </Link>
      <div className="mt-2">
        <DeskHeading title="Payment details" />
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!payment && !error ? <p className="mt-6 text-[#B7D4EE]">Loading payment…</p> : null}
      {payment ? (
        <>
          <article className={`${deskCard} mt-4 p-4`}>
            <div className="flex items-start justify-between gap-3">
              <p className="text-[32px] font-bold tracking-[-0.03em]">{money(payment.amountCents, payment.currency)} <span className="text-[16px] text-[#B7D4EE]">{payment.currency.toUpperCase()}</span></p>
              <StatusPill tone={tone}>{payment.status.replace(/_/g, " ")}</StatusPill>
            </div>
            <div className="mt-4 flex items-center gap-3">
              {payment.listingPhoto ? <img src={payment.listingPhoto} alt="" className="h-16 w-16 rounded-2xl object-cover" /> : <div className="h-16 w-16 rounded-2xl bg-[#123A62]" />}
              <div className="min-w-0">
                <p className="truncate text-[18px] font-bold">{payment.eventName}</p>
                <p className="truncate text-[14px] text-[#B7D4EE]">{payment.venueName || "Venue"}</p>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <PersonPhoto name={payment.customerName} photoUrl={payment.customerPhoto} profileId={payment.customerId} className="h-12 w-12" rounded="rounded-full" />
              <div>
                <p className="text-[16px] font-semibold">{payment.customerName}</p>
                <p className="text-[14px] text-[#B7D4EE]">{payment.guestCount ?? "—"} {payment.guestCount === 1 ? "guest" : "guests"} · Booking {miamiWhen(payment.startsAt)}</p>
              </div>
            </div>
            <p className="mt-2 text-[13px] text-[#9EC4E4]">Payment date {miamiWhen(payment.paidAt)} · Booking status {payment.bookingStatus.replace(/_/g, " ")} · {payment.reference}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Link href={`/operator/bookings/${payment.requestId}`} className="flex h-12 items-center justify-center rounded-2xl border border-[#7EC8FF]/40 text-[15px] font-semibold">
                View booking
              </Link>
              {payment.receiptUrl ? (
                <a href={payment.receiptUrl} target="_blank" rel="noreferrer" className={`flex h-12 items-center justify-center rounded-2xl text-[15px] font-semibold ${deskGradient}`}>
                  Receipt
                </a>
              ) : (
                <button type="button" onClick={() => setReceiptNote("No receipt is stored for this payment.")} className={`flex h-12 items-center justify-center rounded-2xl text-[15px] font-semibold ${deskGradient}`}>
                  Receipt
                </button>
              )}
            </div>
            {receiptNote ? <p className="mt-2 text-[13px] text-[#F6D5DE]">{receiptNote}</p> : null}
            {payment.failureMessage ? <p className="mt-3 text-[14px] text-[#F6D5DE]">Processor: {payment.failureMessage}</p> : null}
            {(payment.status === "failed" || payment.status === "payment_failed") && !payment.failureMessage ? (
              <p className="mt-3 text-[14px] text-[#B7D4EE]">The processor did not store a failure explanation.</p>
            ) : null}
          </article>

          {payment.canRefund ? (
            <section className={`${deskCard} mt-3 p-4`}>
              <h2 className="text-[18px] font-bold">Refund</h2>
              <div className="mt-3 grid grid-cols-2 gap-2" role="tablist" aria-label="Refund type">
                {(["full", "partial"] as const).map((key) => (
                  <button key={key} type="button" role="tab" aria-selected={kind === key} onClick={() => setKind(key)} className={`h-11 rounded-full text-[15px] font-semibold capitalize ${kind === key ? deskGradient : "border border-[#7EC8FF]/35 bg-[#082E58]"}`}>
                    {key}
                  </button>
                ))}
              </div>
              {kind === "partial" ? (
                <label className="mt-3 block text-[13px] text-[#B7D4EE]">
                  Refund amount
                  <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-label="Refund amount" className={`${deskInput} mt-1`} />
                </label>
              ) : null}
              <label className="mt-3 block text-[13px] text-[#B7D4EE]">
                Reason
                <input value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Refund reason" className={`${deskInput} mt-1`} placeholder="Why this refund" />
              </label>
              <p className="mt-2 text-[14px] text-[#D5E8F8]">Available to refund {money(payment.remainingCents, payment.currency)}</p>
              <p className="mt-1 text-[13px] text-[#9EC4E4]">{kind === "full" ? payment.fullEffect : payment.partialEffect}</p>
            </section>
          ) : (
            <p className={`${deskCard} mt-3 p-4 text-[14px] text-[#D5E8F8]`}>{payment.refundBlockedReason}</p>
          )}

          <button type="button" onClick={() => setActivityOpen((open) => !open)} aria-expanded={activityOpen} className={`${deskCard} mt-3 flex h-14 w-full items-center justify-between px-4 text-[16px] font-semibold`}>
            Activity
            <span className="text-[#9EC4E4]">{activityOpen ? "Hide" : "Show"}</span>
          </button>
          {activityOpen ? (
            <ul className={`${deskCard} mt-2 space-y-2 p-4 text-[14px]`}>
              {payment.activity.length === 0 ? <li className="text-[#B7D4EE]">No staff activity is stored on this payment.</li> : null}
              {payment.activity.map((item, index) => (
                <li key={`${item.kind}-${index}`} className="border-b border-[#7EC8FF]/15 pb-2 last:border-0">
                  <p className="font-semibold capitalize">{item.kind.replace(/_/g, " ")}</p>
                  <p className="text-[#B7D4EE]">{item.detail}{item.amountCents != null ? ` · ${money(item.amountCents, payment.currency)}` : ""}</p>
                  <p className="text-[12px] text-[#9EC4E4]">{miamiWhen(item.at)}</p>
                </li>
              ))}
              <li>
                <button type="button" onClick={() => void refresh()} className="h-11 text-[14px] font-semibold text-[#3EC6FF]">Refresh status</button>
              </li>
            </ul>
          ) : null}
          <button type="button" onClick={() => setMoreOpen((open) => !open)} className="mt-3 h-11 text-[14px] font-semibold text-[#B7D4EE]">
            {moreOpen ? "Hide details" : "More details"}
          </button>
          {moreOpen ? (
            <p className="break-all text-[13px] text-[#9EC4E4]">
              Processor reference {payment.processorReference || "Not stored"}
              {payment.cardLast4 ? ` · ${payment.cardBrand || "Card"} ···· ${payment.cardLast4}` : ""}
            </p>
          ) : null}
          <Notice tone={notice.startsWith("Stripe did") || notice.startsWith("Add a") || notice.startsWith("Status could") ? "error" : "ok"}>{notice}</Notice>
        </>
      ) : null}

      {payment?.canRefund ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#7EC8FF]/20 bg-[#061329]/95 px-3 py-3 pl-[84px] backdrop-blur lg:pl-[252px]">
          <button type="button" onClick={() => setReview(true)} className={`mx-auto flex h-12 w-full max-w-[760px] items-center justify-center rounded-2xl text-[16px] font-semibold ${deskGradient}`}>
            Review refund
          </button>
        </div>
      ) : null}

      {review && payment ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 pl-[72px] lg:pl-[240px]" role="dialog" aria-modal="true" aria-label="Confirm refund">
          <div className={`${deskCard} m-3 w-full max-w-[560px] p-4`}>
            <h2 className="text-[22px] font-bold">Confirm refund</h2>
            <p className="mt-2 text-[15px] leading-6 text-[#D5E8F8]">
              {payment.customerName} · {payment.eventName} · {money(refundCents, payment.currency)} {payment.currency.toUpperCase()}
            </p>
            <p className="mt-2 text-[14px] text-[#B7D4EE]">{kind === "full" ? payment.fullEffect : payment.partialEffect}</p>
            <p className="mt-2 text-[13px] text-[#9EC4E4]">Reason: {reason.trim() || "Required"}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => setReview(false)} className="h-12 rounded-2xl border border-[#7EC8FF]/35 font-semibold">Back</button>
              <button type="button" disabled={busy} onClick={() => void confirmRefund()} className={`h-12 rounded-2xl font-semibold ${deskGradient}`}>
                {busy ? "Sending…" : "Confirm refund"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
