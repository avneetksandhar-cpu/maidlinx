"use client";

import { CustomerNav, CUSTOMER_NAV_OFFSET } from "@/components/layout/CustomerNav";
import { PhotoFallback } from "@/components/ui/PhotoFallback";
import {
  bookingReference,
  bookingStatusBadge,
  calendarFilename,
  calendarIcs,
  conciergeHref,
  experienceCategoryBadge,
  guestLabel,
  isAwaitingPayment,
  isPaidBooking,
  isReservationConfirmed,
  meetingMapHref,
  nightParts,
  paymentStatusLabel,
  priceLabel,
  receiptHref,
} from "@/features/bookings/model";
import { moneyLabel } from "@/lib/bookings/purchased-terms";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { bookingNeedsPayment } from "@/lib/orders/payment-state";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  CalendarPlus,
  ChevronRight,
  CreditCard,
  Headset,
  ListChecks,
  MapPin,
  MessageCircle,
  Share2,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

type Booking = {
  id: string;
  title: string;
  startsAt: string;
  status: string;
  source: string;
  amountCents: number | null;
  paymentStatus: string | null;
  wingmanName?: string | null;
  testEvidence?: boolean;
  bookingId?: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  venueLatitude?: number | null;
  venueLongitude?: number | null;
  guestCount?: number | null;
  partySizeNote?: string | null;
  catalogSlug?: string | null;
  bookingKind?: string | null;
  venueConfirmation?: string | null;
  imageUrl?: string | null;
  venuePhoto?: string | null;
  drinkOption?: string | null;
  area?: string | null;
  endsAt?: string | null;
  nightPassCode?: string | null;
  paymentId?: string | null;
  eventId?: string | null;
  answers?: Array<{ label: string; value: string }>;
  currency?: string | null;
  refundedCents?: number | null;
  included?: string | null;
  meetingInstructions?: string | null;
  wingmanPhotoUrl?: string | null;
  wingmanBio?: string | null;
  eventLatitude?: number | null;
  eventLongitude?: number | null;
};

type Host = {
  displayName: string;
  publicVerified: boolean;
} | null;

type RequestPayload = {
  host?: Host;
  quotes?: Array<{ total_cents?: number }>;
  request?: {
    area?: string;
    event_name?: string;
    occasion?: string;
    starts_at?: string;
    status?: string;
    booking_kind?: string;
    source?: string;
  };
};

export default function BookingDetailPage() {
  return (
    <Suspense fallback={<main className="min-h-dvh bg-[#09090D]" />}>
      <BookingDetailInner />
    </Suspense>
  );
}

function BookingDetailInner() {
  const router = useRouter();
  const params = useParams();
  const search = useSearchParams();
  const id = String(params.id ?? "");
  const justPaid = search.get("paid") === "1";
  const [booking, setBooking] = useState<Booking | null>(null);
  const [host, setHost] = useState<Host>(null);
  const [area, setArea] = useState("Miami");
  const [error, setError] = useState("");
  const [payError, setPayError] = useState("");
  const [paying, setPaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [policy, setPolicy] = useState<{ reason: string; refundCents: number; keptCents: number } | null>(null);
  const [cancelError, setCancelError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [answersOpen, setAnswersOpen] = useState(false);
  const [shareNote, setShareNote] = useState("");
  // LOCAL ONLY: "Book again" shows only when /api/account/rebook's live bookable check passes.
  const [rebookHref, setRebookHref] = useState<string | null>(null);

  function refreshBooking() {
    if (!id) return;
    void Promise.all([
      fetch(`/api/account/bookings/${id}`, { cache: "no-store" }).then(async (response) => {
        if (response.status === 401) {
          router.replace(`/auth?next=${encodeURIComponent(`/booking/${id}`)}`);
          return null;
        }
        return response.ok ? response.json() : null;
      }),
      fetch(`/api/requests/${id}`).then(async (response) => (response.ok ? response.json() : null)),
    ])
      .then(([account, request]: [{ booking?: Booking } | null, RequestPayload | null]) => {
        const fromAccount = account?.booking ?? null;
        const row = request?.request;
        if (!fromAccount && !row) {
          setError("Booking not found.");
          return;
        }
        const quote = request?.quotes?.[0];
        const source = row ?? {
          event_name: "",
          occasion: "Night service",
          starts_at: "",
          status: "",
          booking_kind: "",
          source: "",
        };
        const amount =
          fromAccount?.amountCents != null
            ? fromAccount.amountCents
            : quote?.total_cents != null
              ? Number(quote.total_cents)
              : null;
        setBooking(
          fromAccount
            ? { ...fromAccount, amountCents: amount ?? fromAccount.amountCents }
            : {
                id,
                title: String(source.event_name || source.occasion || "Night service"),
                startsAt: String(source.starts_at || ""),
                status: String(source.status || ""),
                source: String(source.booking_kind || source.source || ""),
                amountCents: amount,
                paymentStatus: null,
              },
        );
        // Only show Assigned Wingman when Neon has a real assignment — never marketplace placeholders.
        const named = fromAccount?.wingmanName?.trim() || "";
        setHost(named ? { displayName: named, publicVerified: Boolean(request?.host?.publicVerified) } : null);
        if (row?.area) setArea(String(row.area));
      })
      .catch(() => {
        setBooking((current) => {
          if (!current) setError("Could not load this booking.");
          return current;
        });
      })
      .finally(() => setReady(true));
  }

  useEffect(() => {
    refreshBooking();
  }, [id, router]);

  useLiveCatalog(() => {
    refreshBooking();
  });

  useEffect(() => {
    if (!id) return;
    let live = true;
    void fetch("/api/account/rebook?refresh=0")
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload: { suggestions?: Array<{ sourceBookingId: string | null; bookable: boolean; href: string | null }> } | null) => {
        const match = payload?.suggestions?.find((item) => item.sourceBookingId === id && item.bookable && item.href);
        if (live) setRebookHref(match?.href ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id]);

  async function payNow() {
    if (!booking || paying || justPaid) return;
    setPaying(true);
    setPayError("");
    try {
      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: booking.id }),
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

  async function shareBooking() {
    if (!booking) return;
    const url = typeof window !== "undefined" ? window.location.href : "";
    const text = `${booking.title} · Wingman`;
    try {
      if (navigator.share) {
        await navigator.share({ title: booking.title, text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote("Link copied");
      setTimeout(() => setShareNote(""), 2000);
    } catch {
      // User cancelled share — ignore.
    }
  }

  const when = booking ? nightParts(booking.startsAt) : null;
  const assigned = host?.displayName ?? null;
  const needsPay = Boolean(
    booking && bookingNeedsPayment({ status: booking.status, paymentStatus: booking.paymentStatus }) && !justPaid,
  );
  const statusLabel = !booking
    ? ""
    : justPaid && isAwaitingPayment(booking)
      ? "Confirming payment"
      : bookingStatusBadge({ status: booking.status, paymentStatus: booking.paymentStatus, venueConfirmation: booking.venueConfirmation });
  const reservationConfirmed = Boolean(booking && isReservationConfirmed(booking.status));
  const paid = Boolean(booking && isPaidBooking(booking));
  const mapHref = booking
    ? meetingMapHref({
        venueAddress: booking.venueAddress,
        venueLatitude: booking.venueLatitude ?? booking.eventLatitude,
        venueLongitude: booking.venueLongitude ?? booking.eventLongitude,
      })
    : null;
  const canCalendar = Boolean(
    booking &&
      !["cancelled", "refunded"].includes(booking.status) &&
      calendarIcs({
        ...booking,
        endsAt: booking.endsAt ?? null,
        venueName: booking.venueName ?? null,
        venueAddress: booking.venueAddress ?? null,
      }),
  );
  const guests = guestLabel(booking?.guestCount);
  const fare = booking
    ? priceLabel({
        catalogSlug: booking.catalogSlug ?? null,
        guestCount: booking.guestCount ?? null,
        amountCents: booking.amountCents,
      })
    : null;
  const heroPhoto = booking?.imageUrl || null;
  const address =
    booking?.venueAddress?.trim() ||
    booking?.venueName?.trim() ||
    (area && area !== "Miami" ? area : null);
  const category = booking
    ? experienceCategoryBadge(booking.catalogSlug, booking.bookingKind ?? booking.source)
    : null;
  const ref = booking
    ? bookingReference({
        id: booking.id,
        bookingId: booking.bookingId ?? null,
        nightPassCode: booking.nightPassCode ?? null,
      })
    : "";
  const receipt = booking
    ? receiptHref({
        id: booking.id,
        paymentId: booking.paymentId ?? null,
        paymentStatus: booking.paymentStatus,
        amountCents: booking.amountCents,
      })
    : null;
  const payLabel = booking ? paymentStatusLabel(booking.paymentStatus) : null;
  const dollars = booking?.amountCents != null ? moneyLabel(booking.amountCents, booking.currency ?? "usd") : "—";
  const cancelled = Boolean(booking && ["cancelled", "refunded"].includes(booking.status));
  const statusTone =
    statusLabel === "Confirmed" || statusLabel === "Tonight" || statusLabel === "Wingman assigned"
      ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-300"
      : cancelled
        ? "border-white/20 bg-white/10 text-white/70"
        : "border-[#FF1478]/45 bg-[#FF1478]/20 text-[#FF6FA6]";

  function addToCalendar() {
    if (!booking) return;
    const ics = calendarIcs({
      ...booking,
      endsAt: booking.endsAt ?? null,
      venueName: booking.venueName ?? null,
      venueAddress: booking.venueAddress ?? null,
    });
    if (!ics) return;
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = calendarFilename(booking);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-[#09090D] text-white">
      <header className="z-50 shrink-0 bg-[#09090D]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[430px] items-center justify-between px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={() => router.push("/bookings")}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]"
            aria-label="Back"
          >
            <ArrowLeft size={17} />
          </button>
          <p className="text-sm font-semibold">Booking Details</p>
          <button
            type="button"
            onClick={() => void shareBooking()}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#FF6FA6]"
            aria-label="Share booking"
          >
            <Share2 size={17} />
          </button>
        </div>
        {shareNote ? <p className="pb-2 text-center text-[11px] text-[#FF6FA6]">{shareNote}</p> : null}
      </header>

      <section
        className="mx-auto min-h-0 w-full max-w-[430px] flex-1 overflow-y-auto px-4 pt-2 pb-6"
        style={{ marginBottom: CUSTOMER_NAV_OFFSET }}
      >
        {!ready ? (
          <div className="space-y-3 py-6" aria-hidden>
            <div className="aspect-[16/9] animate-pulse rounded-2xl bg-white/[0.06]" />
            <div className="h-24 animate-pulse rounded-2xl bg-white/[0.06]" />
          </div>
        ) : null}
        {ready && error ? <p className="py-24 text-center text-sm text-white/60">{error}</p> : null}

        {booking ? (
          <>
            {booking.testEvidence ? (
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-[#FF6FA6]">
                Test booking · Stripe test
              </p>
            ) : null}

            <div className="relative aspect-[16/9] overflow-hidden rounded-2xl border border-white/10 bg-[#111115]">
              <PhotoFallback src={heroPhoto} alt="" hideLabel tone="nightlife" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#09090D]/80 via-transparent to-transparent" />
              {category ? (
                <span className="absolute left-3 top-3 rounded-full border border-white/25 bg-black/55 px-3 py-1 text-[10px] font-semibold backdrop-blur">
                  {category}
                </span>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">{booking.title}</h1>
              <span className={cn("rounded-full border px-3 py-1 text-[10px] font-semibold", statusTone)}>
                {statusLabel}
              </span>
            </div>
            {address ? (
              <p className="mt-2 flex items-start gap-2 text-sm text-white/55">
                <MapPin size={15} className="mt-0.5 shrink-0 text-[#FF6FA6]" />
                <span>{address}</span>
              </p>
            ) : null}
            <p className="mt-3 text-sm font-medium leading-6 text-white/80">
              21+ only. Valid government-issued photo ID required upon arrival.
            </p>

            <div className="mt-5 grid grid-cols-3 overflow-hidden rounded-2xl border border-white/10 bg-[#0D0D11]">
              <div className="border-r border-white/10 px-3 py-3">
                <p className="text-[10px] uppercase tracking-[0.08em] text-white/40">Date</p>
                <p className="mt-1 text-xs font-semibold leading-snug">{when?.date ?? "—"}</p>
              </div>
              <div className="border-r border-white/10 px-3 py-3">
                <p className="text-[10px] uppercase tracking-[0.08em] text-white/40">Time</p>
                <p className="mt-1 text-xs font-semibold leading-snug">{when?.time ?? "—"}</p>
              </div>
              <div className="px-3 py-3">
                <p className="text-[10px] uppercase tracking-[0.08em] text-white/40">Guests</p>
                <p className="mt-1 text-xs font-semibold leading-snug">{guests ?? "—"}</p>
              </div>
            </div>
            {booking.partySizeNote ? (
              <p className="mt-3 text-sm leading-6 text-[#FF6FA6]">{booking.partySizeNote}</p>
            ) : null}

            <div className="mt-4 flex items-stretch gap-3 rounded-2xl border border-white/10 bg-[#0D0D11] p-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-white/45">
                  <Wallet size={14} className="text-[#FF6FA6]" />
                  <span className="text-[10px] uppercase tracking-[0.08em]">
                    {needsPay ? "Amount Due" : paid || justPaid ? "Amount Paid" : "Amount"}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <p className="text-2xl font-semibold tracking-[-0.03em]">
                    {needsPay || paid || justPaid || cancelled ? dollars : "—"}
                  </p>
                  {payLabel || needsPay || justPaid ? (
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                        paid
                          ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-300"
                          : "border-[#FF1478]/40 bg-[#FF1478]/15 text-[#FF6FA6]",
                      )}
                    >
                      {justPaid && !paid ? "Confirming" : needsPay ? "Unpaid" : payLabel}
                    </span>
                  ) : null}
                </div>
                {fare?.note ? <p className="mt-1 text-[11px] text-white/40">{fare.note}</p> : null}
                {booking.refundedCents ? (
                  <p className="mt-1 text-[11px] text-white/55">Refunded {moneyLabel(booking.refundedCents, booking.currency ?? "usd")}</p>
                ) : null}
                {!reservationConfirmed && paid ? (
                  <p className="mt-2 text-[11px] leading-4 text-white/40">
                    Payment received. Pending confirmation — not a venue-confirmed reservation yet.
                  </p>
                ) : null}
              </div>
              <div className="w-px bg-white/10" aria-hidden />
              <div className="w-[42%] shrink-0 text-right">
                <p className="text-[10px] uppercase tracking-[0.08em] text-white/40">Booking Reference</p>
                <p className="mt-2 break-all text-sm font-semibold text-white">{ref}</p>
              </div>
            </div>

            {needsPay ? (
              <div className="mt-4">
                <button
                  type="button"
                  disabled={paying}
                  onClick={() => void payNow()}
                  className="flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-base font-semibold text-white shadow-[0_0_20px_rgba(255,20,120,0.35)] disabled:opacity-50"
                >
                  {paying ? "Opening checkout…" : `Pay Now · ${dollars}`}
                </button>
                <p className="mt-2 text-[11px] leading-4 text-white/40">
                  Server-priced Stripe Checkout. Webhook marks paid — this page never does.
                </p>
                {payError ? <p className="mt-2 text-xs text-[#FF6FA6]">{payError}</p> : null}
              </div>
            ) : null}

            {paid || cancelled || assigned ? (
              <div className="mt-5">
                <p className="text-sm font-semibold">Assigned Wingman</p>
                {assigned ? (
                  <div className="mt-3 rounded-2xl border border-white/10 bg-[#0D0D11] p-3">
                    <div className="flex items-center gap-3">
                      {booking.wingmanPhotoUrl ? (
                        <img src={booking.wingmanPhotoUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-sm font-semibold">
                          {assigned.slice(0, 1)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{assigned}</p>
                        <p className="text-xs text-white/45">Assigned for this night</p>
                      </div>
                      <Link
                        href={`/chat?request=${encodeURIComponent(booking.id)}`}
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 px-3 text-sm font-semibold text-[#FF6FA6]"
                      >
                        <MessageCircle size={14} />
                        Contact
                      </Link>
                    </div>
                    {booking.wingmanBio ? <p className="mt-3 text-sm leading-6 text-white/70">{booking.wingmanBio}</p> : null}
                  </div>
                ) : (
                  <p className="mt-3 rounded-2xl border border-white/10 bg-[#0D0D11] p-4 text-sm text-white/70">
                    {cancelled ? "No Wingman was assigned." : "Wingman assignment pending."}
                  </p>
                )}
              </div>
            ) : null}

            <div className="mt-4 rounded-2xl border border-white/10 bg-[#0D0D11] p-4">
              <p className="text-sm font-semibold">What this booking includes</p>
              <p className="mt-2 text-sm leading-6 text-white/70">
                {booking.included?.trim() ||
                  "The Wingman experience at the price you paid. Extra food, drinks, and venue purchases are separate unless listed here."}
              </p>
            </div>
            <div className="mt-3 rounded-2xl border border-white/10 bg-[#0D0D11] p-4">
              <p className="text-sm font-semibold">Meeting instructions</p>
              <p className="mt-2 text-sm leading-6 text-white/70">
                {booking.meetingInstructions?.trim() || "Meeting instructions will show here when they are saved on this booking."}
              </p>
            </div>

            <div className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-[#0D0D11]">
              <button
                type="button"
                onClick={() => setAnswersOpen((open) => !open)}
                className="flex w-full items-center justify-between gap-3 p-4 text-left"
              >
                <span className="flex items-center gap-3">
                  <ListChecks size={18} className="text-[#FF1478]" />
                  <span className="text-sm font-semibold">Booking Questions & Your Answers</span>
                </span>
                <ChevronRight
                  size={17}
                  className={cn("text-white/35 transition-transform", answersOpen && "rotate-90")}
                />
              </button>
              {answersOpen ? (
                <div className="border-t border-white/10 px-4 pb-4">
                  {booking.answers && booking.answers.length > 0 ? (
                    <dl className="mt-3 space-y-3">
                      {booking.answers.map((item) => (
                        <div key={item.label}>
                          <dt className="text-[11px] text-white/40">{item.label}</dt>
                          <dd className="mt-0.5 text-sm text-white/85">{item.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="mt-3 text-sm text-white/50">No answers on file for this booking.</p>
                  )}
                </div>
              ) : null}

              {receipt ? (
                <Link
                  href={receipt}
                  className="flex items-center justify-between gap-3 border-t border-white/10 p-4"
                >
                  <span className="flex items-center gap-3">
                    <CreditCard size={18} className="text-[#FF1478]" />
                    <span className="text-sm font-semibold">Payment Receipt</span>
                  </span>
                  <ChevronRight size={17} className="text-white/35" />
                </Link>
              ) : (
                <div className="flex items-center justify-between gap-3 border-t border-white/10 p-4 opacity-45">
                  <span className="flex items-center gap-3">
                    <CreditCard size={18} className="text-[#FF1478]" />
                    <span className="text-sm font-semibold">Payment Receipt</span>
                  </span>
                  <span className="text-[11px] text-white/50">{needsPay || justPaid ? "After payment" : "Unavailable"}</span>
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2">
              {mapHref ? (
                <a
                  href={mapHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-white/15 bg-[#0D0D11] px-2 text-center text-[11px] font-semibold text-white"
                >
                  <MapPin size={20} className="text-[#FF1478]" />
                  View on Map
                </a>
              ) : (
                <div className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#0D0D11]/60 px-2 text-center text-[11px] font-semibold text-white/35">
                  <MapPin size={20} />
                  Map unavailable
                </div>
              )}
              {canCalendar ? (
                <button
                  type="button"
                  onClick={addToCalendar}
                  className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-white/15 bg-[#0D0D11] px-2 text-center text-[11px] font-semibold text-white"
                >
                  <CalendarPlus size={20} className="text-[#FF1478]" />
                  Add to Calendar
                </button>
              ) : (
                <div className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#0D0D11]/60 px-2 text-center text-[11px] font-semibold text-white/35">
                  <CalendarPlus size={20} />
                  Calendar
                </div>
              )}
              <Link
                href={conciergeHref({ id, bookingId: booking.bookingId ?? null })}
                className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-white/15 bg-[#0D0D11] px-2 text-center text-[11px] font-semibold text-white"
              >
                <Headset size={20} className="text-[#FF1478]" />
                Support
              </Link>
            </div>

            {rebookHref ? (
              <Link
                href={rebookHref}
                className="mt-4 flex h-12 items-center justify-center rounded-2xl border border-white/15 bg-[#0D0D11] text-sm font-semibold text-white"
              >
                Book again
              </Link>
            ) : null}

            {!cancelled ? (
              <div className="mt-5 overflow-hidden rounded-2xl border border-white/10">
                {!policy ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelError("");
                      void fetch(`/api/bookings/${id}/cancel`)
                        .then(async (response) => {
                          const payload = (await response.json()) as {
                            reason?: string;
                            refundCents?: number;
                            keptCents?: number;
                            error?: string;
                          };
                          if (!response.ok) {
                            setCancelError(payload.error ?? "We couldn't read the cancellation policy.");
                            return;
                          }
                          setPolicy({
                            reason: payload.reason ?? "",
                            refundCents: payload.refundCents ?? 0,
                            keptCents: payload.keptCents ?? 0,
                          });
                        })
                        .catch(() => setCancelError("We couldn't read the cancellation policy."));
                    }}
                    className="flex h-12 w-full items-center justify-center px-4 text-sm font-semibold text-white"
                  >
                    Request Cancellation / Refund
                  </button>
                ) : (
                  <div className="space-y-3 p-4">
                    <p className="text-sm leading-6 text-white/70">{policy.reason}</p>
                    <p className="text-xs text-white/45">
                      Expected refund{" "}
                      {(policy.refundCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}.
                      Kept {(policy.keptCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}.
                    </p>
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={() => {
                        setCancelling(true);
                        setCancelError("");
                        void fetch(`/api/bookings/${id}/cancel`, { method: "POST" })
                          .then(async (response) => {
                            const payload = (await response.json()) as { error?: string };
                            if (!response.ok) {
                              setCancelError(payload.error ?? "We couldn't cancel this.");
                              return;
                            }
                            router.push("/bookings");
                          })
                          .catch(() => setCancelError("We couldn't cancel this."))
                          .finally(() => setCancelling(false));
                      }}
                      className="h-11 w-full rounded-xl bg-white text-sm font-semibold text-[#09090D] disabled:opacity-40"
                    >
                      {cancelling ? "Cancelling…" : "Confirm cancellation"}
                    </button>
                  </div>
                )}
                {cancelError ? <p className="px-4 pb-3 text-xs text-[#FF6FA6]">{cancelError}</p> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </section>
      <CustomerNav />
    </main>
  );
}
