"use client";

import { PhotoFallback } from "@/components/ui/PhotoFallback";
import { bookingReference, guestLabel, nightParts } from "@/features/bookings/model";
import { moneyLabel } from "@/lib/bookings/purchased-terms";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type OrderItem = {
  id: string;
  request_id: string | null;
  kind: string;
  experience_name: string;
  venue_name: string | null;
  guest_count: number;
  unit_price_cents: number;
  request_status: string | null;
};

type Order = {
  id: string;
  status: string;
  total_cents: number;
};

type Confirmation = {
  requestId: string | null;
  title: string;
  venueName: string | null;
  photoUrl: string | null;
  startsAt: string | null;
  guestCount: number | null;
  amountCents: number | null;
  currency: string;
  reference: string | null;
  paymentStatus: string | null;
  requestStatus: string | null;
  verified: boolean;
  pending: boolean;
};

export function OrderConfirmScreen({ orderId }: { orderId: string }) {
  const search = useSearchParams();
  const returnedFromCheckout = search.get("paid") === "1";
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [confirmation, setConfirmation] = useState<Confirmation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  const verifiedRef = useRef(false);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const response = await fetch(`/api/orders/${orderId}`, { cache: "no-store" });
        const payload = (await response.json()) as {
          order?: Order;
          items?: OrderItem[];
          confirmation?: Confirmation[];
          error?: string;
        };
        if (stop) return;
        if (!response.ok || payload.error || !payload.order) {
          setError(payload.error ?? "Order not found.");
          return;
        }
        setError(null);
        setOrder(payload.order);
        setItems(payload.items ?? []);
        const rows = payload.confirmation ?? [];
        setConfirmation(rows);
        verifiedRef.current = rows.some((row) => row.verified);
      } catch {
        if (!stop) setError("Could not load this order.");
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (verifiedRef.current) return;
      if (document.visibilityState === "hidden") return;
      void load();
    }, 2000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [orderId]);

  const lead = confirmation[0] ?? null;
  const verified = Boolean(lead?.verified);
  const pending = Boolean(returnedFromCheckout && lead && !lead.verified && lead.pending) || Boolean(returnedFromCheckout && !lead && !error);
  const unpaid =
    !verified &&
    !returnedFromCheckout &&
    (order?.status === "pending_payment" ||
      order?.status === "payment_failed" ||
      (items.length > 0 && items.every((item) => item.request_status === "payment_pending" || item.request_status === "draft")));
  const payRequestId = lead?.requestId ?? items.find((item) => item.request_id)?.request_id ?? null;
  const when = lead?.startsAt ? nightParts(lead.startsAt) : null;
  const guests = guestLabel(lead?.guestCount ?? null);
  const amount =
    lead?.amountCents != null ? moneyLabel(lead.amountCents, lead.currency) : order ? moneyLabel(order.total_cents, "usd") : null;
  const reference = lead?.requestId
    ? bookingReference({ id: lead.requestId, bookingId: null, nightPassCode: lead.reference })
    : null;
  const bookingHref = lead?.requestId ? `/booking/${encodeURIComponent(lead.requestId)}` : "/bookings";

  async function payNow() {
    if (!payRequestId || paying) return;
    setPaying(true);
    setPayError(null);
    try {
      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: payRequestId }),
      });
      const payload = (await response.json()) as { url?: string; error?: string };
      if (payload.url) {
        window.location.href = payload.url;
        return;
      }
      setPayError(payload.error ?? "Payment is not available right now.");
    } catch {
      setPayError("Payment is not available right now.");
    } finally {
      setPaying(false);
    }
  }

  const headline = verified ? "Booking confirmed" : pending || returnedFromCheckout ? "Confirming payment" : unpaid ? "Finish payment" : "Booking";
  const detail = verified
    ? "Stripe verified this payment. Refreshing this page does not create another booking."
    : pending || returnedFromCheckout
      ? "Payment is still processing. This page updates automatically and does not create another booking."
      : unpaid
        ? "Your booking is waiting on payment."
        : "Open the booking for the saved details.";

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[430px] bg-[#09090D] px-4 pb-10 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
      <p className="text-[11px] font-semibold tracking-[0.2em] text-[#FF6FA6]">WINGMAN</p>
      <h1 className="mt-2 text-[32px] font-semibold leading-tight tracking-[-0.04em]">{headline}</h1>
      <p className="mt-2 text-sm leading-6 text-white/60">{detail}</p>
      {error ? <p className="mt-4 text-sm text-[#FF6FA6]">{error}</p> : null}

      {lead ? (
        <article className="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-[#0D0D11]">
          <div className="relative aspect-[16/9] bg-[#111115]">
            <PhotoFallback src={lead.photoUrl} alt="" hideLabel tone="nightlife" />
          </div>
          <div className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[22px] font-semibold leading-tight">{lead.title}</h2>
              <span className="shrink-0 rounded-full border border-white/15 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-white/70">
                {verified ? (lead.paymentStatus === "refunded" ? "Refunded" : "Paid") : "Pending"}
              </span>
            </div>
            {lead.venueName ? <p className="text-sm text-white/55">{lead.venueName}</p> : null}
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-white/40">Date</dt>
                <dd className="mt-1 font-semibold">{when?.date ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-white/40">Time</dt>
                <dd className="mt-1 font-semibold">{when ? `${when.time} ET` : "—"}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-white/40">Guests</dt>
                <dd className="mt-1 font-semibold">{guests ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-white/40">{verified ? "Amount paid" : "Amount"}</dt>
                <dd className="mt-1 font-semibold">{amount ?? "—"}</dd>
              </div>
            </dl>
            {reference ? (
              <p className="text-sm text-white/70">
                Booking reference <span className="font-semibold text-white">{reference}</span>
              </p>
            ) : null}
          </div>
        </article>
      ) : !error ? (
        <div className="mt-6 h-56 animate-pulse rounded-2xl bg-white/[0.06]" aria-hidden />
      ) : null}

      {unpaid && payRequestId ? (
        <button
          type="button"
          disabled={paying}
          onClick={() => void payNow()}
          className="mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold disabled:opacity-50"
        >
          {paying ? "Opening checkout…" : `Pay now${amount ? ` · ${amount}` : ""}`}
        </button>
      ) : null}
      {payError ? <p className="mt-2 text-center text-sm text-[#FF6FA6]">{payError}</p> : null}

      <Link
        href={bookingHref}
        className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-white text-sm font-semibold text-[#09090D]"
      >
        View booking
      </Link>
    </main>
  );
}
