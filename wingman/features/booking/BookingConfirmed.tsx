"use client";

import { CustomerNav } from "@/components/layout/CustomerNav";
import { customerReservationLabel, customerReservationState } from "@/lib/bookings/customer-status";
import { removeCartItems, takeCheckoutItems } from "@/lib/cart/store";
import { ArrowRight, CalendarDays, Check, Clock3, MapPin, Users } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

type OrderItem = {
  id: string;
  kind: string;
  experience_name: string;
  venue_name: string | null;
  guest_count: number;
  drink_option: string | null;
  request_status?: string | null;
  night_pass_code: string | null;
  pass_url: string | null;
  booking_starts_at: string | null;
  area: string | null;
  wingman_name: string | null;
  confirmation_pending?: boolean;
  wingman_photo_url?: string | null;
  business_phone?: string | null;
  chat_url?: string | null;
  request_id?: string | null;
};

type Order = { status: string; total_cents?: number | null; stripe_mode?: string | null };

export function BookingConfirmed() {
  const router = useRouter();
  const search = useSearchParams();
  const orderId = search.get("order");
  const requestId = search.get("request");
  const returned = search.get("paid") === "1";
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [hold, setHold] = useState<{
    paid: boolean;
    status: string;
    slotStatus: string | null;
    paymentStatus: string | null;
    reference: string;
    passCode: string | null;
    eventName: string;
    wingmanFirstName: string | null;
    date: string | null;
    time: string | null;
    partySize: number;
    totalCents: number | null;
    quotedCents: number | null;
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (requestId) {
      let attempts = 0;
      let cancelled = false;
      const loadHold = async () => {
        try {
          const response = await fetch(`/api/bookings/${requestId}`);
          const payload = (await response.json()) as { booking?: typeof hold; error?: string };
          if (cancelled) return;
          if (response.status === 401) {
            router.push(`/auth?next=${encodeURIComponent(`/booking/confirmed?request=${requestId}`)}`);
            return;
          }
          if (!response.ok || !payload.booking) {
            setError("Something went wrong.");
            return;
          }
          setHold(payload.booking);
          const waiting = payload.booking.status === "payment_pending" || payload.booking.status === "draft";
          if (waiting && attempts < 12) {
            attempts += 1;
            window.setTimeout(() => void loadHold(), 2000);
          }
        } catch {
          if (!cancelled) setError("Something went wrong.");
        }
      };
      void loadHold();
      return () => {
        cancelled = true;
      };
    }
    if (!orderId) return;
    let cancelled = false;
    let attempts = 0;
    const load = async () => {
      try {
        const response = await fetch(`/api/orders/${orderId}`);
        const payload = (await response.json()) as { order?: Order; items?: OrderItem[]; error?: string };
        if (cancelled) return;
        if (payload.error || !payload.order) {
          setError("Something went wrong.");
          return;
        }
        setOrder(payload.order);
        setItems(payload.items ?? []);
        if (payload.order.status === "paid") {
          const purchased = takeCheckoutItems();
          if (purchased.length > 0) removeCartItems(purchased);
        }
        const stillPending = payload.order.status === "pending_payment" || (payload.items ?? []).some((item) => item.confirmation_pending);
        if (stillPending && returned && attempts < 12) {
          attempts += 1;
          window.setTimeout(() => void load(), 2000);
        }
      } catch {
        if (!cancelled) setError("Something went wrong.");
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [orderId, requestId, returned, router]);

  const assignedName = items.find((item) => item.wingman_name)?.wingman_name || hold?.wingmanFirstName || "";
  const paidOnline = order?.status === "paid" || hold?.paymentStatus === "paid";
  const confirmed = items.some((item) => item.request_status === "confirmed");
  const pending = paidOnline && !confirmed;
  const testMode = (order?.stripe_mode ?? "test") !== "live";
  const reserved = order?.status === "reserved";
  const paid = reserved || paidOnline || hold?.paid === true;
  const holdFailed = hold?.slotStatus === "failed" || hold?.slotStatus === "expired" || hold?.status === "cancelled";
  const dueCents = hold?.quotedCents ?? hold?.totalCents;

  return (
    <main className="min-h-screen bg-[#09090D] pb-28 text-white">
      <section className="mx-auto max-w-md px-4 pt-10 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#FF1478]">
          <Check size={30} strokeWidth={2.5} />
        </div>
        <h1 className="mt-5 text-3xl font-semibold tracking-[-0.03em]">
          {reserved ? "REQUEST RECEIVED" : confirmed ? "CONFIRMED" : paidOnline && pending ? "Payment received—confirmation pending." : holdFailed ? "This request was not completed." : orderId || requestId ? "Checking payment" : "Nothing to show yet"}
        </h1>
        <p className="mx-auto mt-2 max-w-[280px] text-sm leading-6 text-white/45">
          {reserved
            ? "We've received your reservation request."
            : confirmed
              ? "Anderson is assigned. This booking is confirmed."
            : paidOnline && pending
              ? "Payment received. Fulfillment is pending — this is not yet a venue-confirmed reservation."
              : holdFailed
                ? "You can choose the night again. Nothing was charged online."
              : orderId || requestId
                ? "Checking this payment."
                : "This page opens after checkout."}
        </p>
        {confirmed && assignedName ? (
          <p className="mx-auto mt-2 max-w-[280px] text-sm leading-6 text-white/45">{assignedName} is assigned to your night.</p>
        ) : null}
        {paidOnline && order && order.total_cents != null ? (
          <p className="mt-3 text-lg font-semibold">
            {(order.total_cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} paid
            {testMode ? <span className="mt-1 block text-xs font-normal text-white/45">Test mode. This is not a live charge.</span> : null}
          </p>
        ) : null}
        {reserved && order && order.total_cents != null ? (
          <p className="mt-3 text-lg font-semibold">
            Reservation total · {(order.total_cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
          </p>
        ) : null}
        {reserved ? (
          <ol className="mx-auto mt-6 max-w-[280px] space-y-2 text-left text-sm leading-6 text-white/75">
            <li>1. Wingman reviews your request</li>
            <li>2. Availability is confirmed</li>
            <li>3. You&apos;ll receive your reservation details</li>
          </ol>
        ) : null}
        {paid && !paidOnline && dueCents != null ? (
          <p className="mt-3 text-lg font-semibold">
            Total due · {(dueCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
          </p>
        ) : null}
        {error ? <p className="mt-4 text-sm text-white/60">{error}</p> : null}
      </section>

      {hold && paid ? (
        <section className="mx-auto mt-8 max-w-md space-y-2 px-4 text-sm text-white/80">
          <p>Wingman · {hold.wingmanFirstName ?? "Wingman assignment in progress"}</p>
          <p>Night · {hold.eventName}</p>
          <p>When · {[hold.date, hold.time].filter(Boolean).join(" · ") || "On the booking"}</p>
          <p>Party · {hold.partySize}</p>
          <p>{paidOnline ? "Paid" : "Total due"} · {dueCents != null ? (dueCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) : "On the receipt"}</p>
          <p>Booking number · {hold.passCode ?? hold.reference}</p>
          <button type="button" onClick={() => router.push(`/booking/${requestId}/support`)} className="mt-3 text-[#C8B38B]">Contact support</button>
        </section>
      ) : null}

      {paid && items.length > 0 ? (
        <section className="mx-auto mt-8 max-w-md space-y-4 px-4">
          {items.map((item) => (
            <BookingPass key={item.id} item={item} />
          ))}
        </section>
      ) : null}

      <section className="mx-auto mt-6 max-w-md px-4">
        <button type="button" onClick={() => router.push("/bookings")} className="flex w-full items-center justify-between rounded-xl bg-[#FF1478] px-5 py-4 text-sm font-semibold">
          <span>View My Bookings</span>
          <ArrowRight size={17} />
        </button>
        <button type="button" onClick={() => router.push("/discover")} className="mt-3 h-12 w-full rounded-xl border border-white/10 bg-[#0D0D11] px-5 text-sm font-medium text-white">
          Back to Discover
        </button>
      </section>
      <CustomerNav />
    </main>
  );
}

function BookingPass({ item }: { item: OrderItem }) {
  const when = item.booking_starts_at ? new Date(item.booking_starts_at) : null;
  const date = when
    ? when.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })
    : "Date on the booking";
  const time = when
    ? when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })
    : "Time on the booking";
  const vip = item.kind === "vip_table";
  const state = customerReservationState({
    status: item.request_status || (item.wingman_name ? "wingman_assigned" : "awaiting_wingman_assignment"),
    wingmanName: item.wingman_name,
  });
  const detail = item.wingman_name ? item.wingman_name : "Wingman not assigned yet";

  return (
    <article className="overflow-hidden rounded-2xl border border-white/10 bg-[#0D0D11]">
      <div className="p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.08em] text-[#FF1478]">{vip ? "VIP Table" : "Wingman"}</p>
            <h2 className="mt-1 text-xl font-semibold">{item.venue_name || item.experience_name}</h2>
            <p className="mt-1 text-xs text-white/40">{item.experience_name}</p>
            <p className="mt-1 text-xs text-white/40">{item.request_status === "confirmed" ? detail : "Payment received—confirmation pending."}</p>
          </div>
          <div className="rounded-full border border-[#FF1478]/30 bg-[#FF1478]/10 px-3 py-1 text-[10px] font-semibold text-[#FF6FA6]">
            {customerReservationLabel(state)}
          </div>
        </div>
        {item.request_status === "confirmed" ? (
          <div className="mt-5 flex items-center gap-3">
            {item.wingman_photo_url ? (
              <img src={item.wingman_photo_url} alt="Anderson" className="h-16 w-16 rounded-full object-cover" />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10 text-sm font-semibold">A</div>
            )}
            <div className="flex flex-1 flex-col gap-2">
              <p className="text-sm font-semibold">Anderson</p>
              {item.chat_url ? (
                <a href={item.chat_url} className="flex h-11 items-center justify-center rounded-xl border border-white text-sm font-semibold">Message Anderson</a>
              ) : null}
              {item.business_phone ? (
                <a href={`tel:${item.business_phone}`} className="flex h-11 items-center justify-center rounded-xl bg-white text-sm font-semibold text-black">Call Anderson</a>
              ) : (
                <p className="text-xs text-white/45">Call Anderson is not available until his business number is configured.</p>
              )}
            </div>
          </div>
        ) : null}
        <div className="mt-5 grid grid-cols-2 gap-3 text-xs text-white/55">
          <div className="flex items-center gap-2">
            <CalendarDays size={14} className="text-[#FF1478]" />
            {date}
          </div>
          <div className="flex items-center gap-2">
            <Clock3 size={14} className="text-[#FF1478]" />
            {time}
          </div>
          <div className="col-span-2 flex items-center gap-2">
            <MapPin size={14} className="text-[#FF1478]" />
            {item.area || "Miami"}
          </div>
          <div className="col-span-2 flex items-center gap-2">
            <Users size={14} className="text-[#FF1478]" />
            {item.guest_count} {item.guest_count === 1 ? "guest" : "guests"}
            {item.drink_option ? ` · ${item.drink_option}` : ""}
          </div>
        </div>
      </div>
      <div className="border-t border-dashed border-white/10 bg-white/[0.02] p-4">
        {item.pass_url && item.night_pass_code ? (
          <PassQr url={item.pass_url} code={item.night_pass_code} />
        ) : item.night_pass_code ? (
          <div>
            <p className="text-xs font-semibold">Reference · <span className="font-mono tracking-[0.12em]">{item.night_pass_code}</span></p>
            <p className="mt-1 text-[11px] leading-5 text-white/35">Keep this reference. Test-mode payment is recorded. It is not entry until a Wingman is assigned.</p>
          </div>
        ) : (
          <p className="text-xs text-white/40">The booking reference appears here once the reservation is recorded.</p>
        )}
      </div>
    </article>
  );
}

function PassQr({ url, code }: { url: string; code: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    void QRCode.toDataURL(url, { margin: 1, width: 192 }).then(setSrc);
  }, [url]);
  return (
    <div className="flex items-center gap-4">
      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white">
        {src ? <img src={src} alt="Booking pass" width={96} height={96} /> : null}
      </div>
      <div>
        <p className="text-xs font-semibold">Booking pass</p>
        <p className="mt-1 text-[11px] leading-5 text-white/35">Present this pass if requested when checking in.</p>
        <p className="mt-3 font-mono text-[10px] tracking-[0.12em] text-white/35">{code}</p>
      </div>
    </div>
  );
}
