"use client";

import { CustomerNav, CUSTOMER_NAV_OFFSET } from "@/components/layout/CustomerNav";
import { useKeyboardInset } from "@/components/ui/useKeyboardInset";
import { readPartyNotice } from "@/lib/cart/party";
import { cartItemsToCharge } from "@/lib/cart/selection";
import { bookingStepBackHref, cartBackItem } from "@/lib/cart/return-step";
import { loadCart, rememberCheckoutItems, updateCartItem } from "@/lib/cart/store";
import { useHydratedCart } from "@/lib/cart/use-cart";
import { storedInclusionLines } from "@/lib/catalog/customer-copy";
import { fixedPartySize } from "@/lib/catalog/party-size";
import { EXTRAS_DEFAULT } from "@/lib/catalog/types";
import type { CatalogProduct } from "@/lib/catalog/types";
import { readRegion } from "@/lib/i18n/preferences";
import { checkoutAcksComplete, emptyCheckoutAcks, type CheckoutAckKey } from "@/lib/orders/acks";
import {
  CHECKOUT_AGE_ID_NOTICE,
  CHECKOUT_POLICY_ITEMS,
  CHECKOUT_POLICY_LINKS,
  CHECKOUT_TERMS_VERSION,
  experienceRequiresArrivalId,
} from "@/lib/orders/terms";
import { ArrowLeft, CalendarCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useEffect, useMemo, useRef, useState } from "react";

function customerMessage(value: unknown) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || /select |insert |postgres|supabase|stack|syntax error|relation |column |process\.env|localhost/i.test(text)) {
    return "Something went wrong.";
  }
  return text;
}

function dollars(cents: number) {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  });
}

function miamiDate(value: string | null | undefined) {
  if (!value) return "Date on the booking";
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return "Date on the booking";
  return when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" });
}

function miamiTime(value: string | null | undefined) {
  if (!value) return "Time on the booking";
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return "Time on the booking";
  return when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}

export function CheckoutScreen() {
  useKeyboardInset();
  const router = useRouter();
  const search = useSearchParams();
  const itemId = search.get("item");
  const { items, ready } = useHydratedCart();
  const paying = useMemo(() => cartItemsToCharge(items, itemId), [items, itemId]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contact, setContact] = useState<{ displayName: string | null; email: string; phone: string | null } | null>(null);
  const [name, setName] = useState("");
  const [countryCode, setCountryCode] = useState("+1");
  const [phone, setPhone] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [acks, setAcks] = useState<Record<CheckoutAckKey, boolean>>(emptyCheckoutAcks);
  const [quote, setQuote] = useState<{
    subtotalCents: number;
    feeCents: number;
    totalCents: number;
    lines: Array<{ id: string; lineTotalCents: number; label?: string; startsAt?: string | null }>;
    changes: string[];
  } | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [changeAck, setChangeAck] = useState(false);
  const [partyNotice, setPartyNotice] = useState<string | null>(null);
  const [stripeMode, setStripeMode] = useState<"test" | "live" | null>(null);

  useEffect(() => {
    void fetch("/api/account/me")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: {
        profile?: {
          displayName?: string | null;
          email?: string;
          phone?: string | null;
        };
      } | null) => {
        if (!payload?.profile?.email) return;
        setContact({
          displayName: payload.profile.displayName ?? null,
          email: payload.profile.email,
          phone: payload.profile.phone ?? null,
        });
        setName(payload.profile.displayName ?? "");
        setPhone(payload.profile.phone ?? "");
      })
      .catch(() => setContact(null));
  }, []);

  useEffect(() => {
    void fetch("/api/stripe/status")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { mode?: string } | null) => {
        setStripeMode(payload?.mode === "live" ? "live" : "test");
      })
      .catch(() => setStripeMode("test"));
  }, []);

  useEffect(() => {
    void fetch("/api/catalog")
      .then((response) => (response.ok ? response.json() : { products: [] }))
      .then((payload: { products?: CatalogProduct[] }) => setProducts(payload.products ?? []))
      .catch(() => setProducts([]));
  }, []);

  const priced = useMemo(
    () =>
      paying.map((item) => {
        const product =
          item.kind === "wingman_experience"
            ? products.find((row) => row.slug === item.catalogSlug && row.active) ?? null
            : null;
        const quantity = Math.max(1, item.quantity ?? 1);
        const quoted = quote?.lines.find((line) => line.id === item.id);
        const lineTotal = quoted?.lineTotalCents ?? null;
        return {
          id: item.id,
          event: item.eventTitle || item.experienceName || "Night",
          experience: product?.name || item.experienceName || "Wingman experience",
          venue: item.venueName || "Miami",
          date: miamiDate(quoted?.startsAt || item.startsAt),
          time: miamiTime(quoted?.startsAt || item.startsAt),
          guests: `${item.guestCount} ${item.guestCount === 1 ? "guest" : "guests"}`,
          fareLabel: lineTotal != null ? dollars(lineTotal) : null,
          drink: item.drinkOption || null,
          group: item.groupComposition === "man" ? "Man" : item.groupComposition === "woman" ? "Woman" : null,
          included: storedInclusionLines(product?.includedCopy).join(" · ") || null,
          extras: (() => {
            const copy = String(product?.extrasCopy ?? "").trim();
            if (!copy) return EXTRAS_DEFAULT;
            return copy;
          })(),
          quantity,
          lineTotal,
        };
      }),
    [paying, products, quote],
  );

  const serverTotal = quote?.totalCents ?? null;
  const termsReady = checkoutAcksComplete(acks);
  const showArrivalIdNotice = paying.some((item) => experienceRequiresArrivalId(item.catalogSlug));
  const needsPlusOne = paying.some(
    (item) =>
      fixedPartySize(item.catalogSlug) == null &&
      item.guestCount >= 2 &&
      item.groupComposition !== "man" &&
      item.groupComposition !== "woman",
  );
  const priceChanges = quote?.changes ?? [];
  const canPay =
    ready
    && paying.length > 0
    && serverTotal != null
    && !loading
    && !needsPlusOne
    && termsReady
    && (priceChanges.length === 0 || changeAck)
    && name.trim().length >= 2
    && phone.replace(/\D/g, "").length >= 6
    && smsConsent;

  function toggleAck(key: CheckoutAckKey) {
    setAcks((current) => ({ ...current, [key]: !current[key] }));
  }

  useEffect(() => {
    if (!ready) return;
    setPartyNotice(readPartyNotice());
  }, [ready, paying]);

  const payingRef = useRef(paying);
  payingRef.current = paying;
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const changeKey = useRef("");

  async function refreshQuote() {
    const current = payingRef.current;
    if (!readyRef.current || current.length === 0) {
      setQuote(null);
      return;
    }
    try {
      const response = await fetch("/api/cart/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: current }),
      });
      const payload = (await response.json()) as {
        subtotalCents?: number;
        feeCents?: number;
        totalCents?: number;
        changes?: string[];
        lines?: Array<{ id: string; lineTotalCents?: number; label?: string; startsAt?: string | null }>;
        error?: string;
      };
      if (!response.ok || payload.totalCents == null) {
        setQuote(null);
        setQuoteError(customerMessage(payload.error));
        return;
      }
      const nextChanges = Array.isArray(payload.changes) ? payload.changes.filter((line) => line.trim()) : [];
      const nextKey = nextChanges.join("\n");
      if (changeKey.current !== nextKey) {
        changeKey.current = nextKey;
        setChangeAck(false);
      }
      setQuoteError(null);
      setQuote({
        subtotalCents: payload.subtotalCents ?? payload.totalCents,
        feeCents: payload.feeCents ?? 0,
        totalCents: payload.totalCents,
        changes: nextChanges,
        lines: (payload.lines ?? [])
          .filter((line) => line.lineTotalCents != null)
          .map((line) => ({
            id: line.id,
            lineTotalCents: line.lineTotalCents as number,
            label: line.label,
            startsAt: line.startsAt ?? null,
          })),
      });
    } catch {
      setQuote(null);
      setQuoteError("Could not price this checkout.");
    }
  }

  useEffect(() => {
    if (!ready || paying.length === 0) {
      setQuote(null);
      return;
    }
    const handle = window.setTimeout(() => {
      void refreshQuote();
    }, 200);
    return () => window.clearTimeout(handle);
  }, [paying, ready]);

  useLiveCatalog(() => {
    void refreshQuote();
  });

  async function confirmBooking() {
    if (loading) return;
    setLoading(true);
    setError(null);
    if (!termsReady) {
      setLoading(false);
      setError("Check every Terms & Conditions item before you pay.");
      return;
    }
    const checkedAcks = Object.fromEntries(
      CHECKOUT_POLICY_ITEMS.map((item) => [item.key, true]),
    ) as Record<CheckoutAckKey, boolean>;
    let response: Response;
    try {
      response = await fetch("/api/cart/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: paying.map((item) => {
            const line = quote?.lines.find((entry) => entry.id === item.id);
            if (!line) return item;
            return {
              ...item,
              clientAmountCents: line.lineTotalCents,
              startsAt: line.startsAt ?? item.startsAt,
            };
          }),
          contact: { name, phone, countryCode, smsConsent },
          acks: checkedAcks,
          termsVersion: CHECKOUT_TERMS_VERSION,
          language: readRegion().language,
        }),
      });
    } catch {
      setLoading(false);
      setError("Payment could not start. Check your connection and try again.");
      return;
    }
    const data = (await response.json()) as { url?: string; error?: string };
    setLoading(false);
    if (response.status === 401) {
      const next = itemId ? `/checkout?item=${encodeURIComponent(itemId)}` : "/checkout";
      router.push(`/auth?next=${encodeURIComponent(next)}`);
      return;
    }
    if (!response.ok || !data.url) {
      setError(customerMessage(data.error));
      return;
    }
    rememberCheckoutItems(paying.map((item) => item.id));
    window.location.href = data.url;
  }

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#09090D] text-white" style={{ paddingBottom: `calc(${CUSTOMER_NAV_OFFSET} + 8.5rem)` }}>
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#09090D]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-4">
          <button
            type="button"
            onClick={() => {
              const href = bookingStepBackHref(cartBackItem(loadCart(), itemId));
              router.push(href ?? "/discover");
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]"
            aria-label="Back"
          >
            <ArrowLeft size={17} />
          </button>
          <div className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.08em]">Payment</p>
            <p className="mt-0.5 flex items-center justify-center gap-1 text-[10px] uppercase tracking-[0.08em] text-white/40">
              <CalendarCheck size={10} />
              {stripeMode === "live" ? "Stripe live checkout" : stripeMode === "test" ? "Stripe test mode" : "Stripe checkout"}
            </p>
          </div>
          <span className="h-11 w-11" aria-hidden />
        </div>
      </header>
      <section className="mx-auto max-w-md px-4 pt-5">
        {!ready ? <div className="h-40 animate-pulse rounded-2xl bg-white/[0.06]" aria-hidden /> : null}
        {ready && paying.length === 0 ? (
          <div className="py-24 text-center">
            <h1 className="text-xl font-semibold">{itemId ? "That item is not in your cart" : "Nothing to pay"}</h1>
            <button type="button" onClick={() => router.push("/discover")} className="mt-6 rounded-xl bg-[#FF1478] px-5 py-3 text-sm font-semibold text-white">
              Explore Miami
            </button>
          </div>
        ) : null}
        {ready && paying.length > 0 ? (
          <>
            {partyNotice ? (
              <p className="mt-4 rounded-xl border border-[#FF1478]/40 bg-[#FF1478]/10 px-4 py-3 text-sm leading-6 text-white">
                {partyNotice}
              </p>
            ) : null}
            <div className="mt-2">
              <p className="text-sm font-semibold tracking-[0.08em]">YOUR RESERVATION</p>
              <div className="mt-3 space-y-3">
                {priced.map((item) => (
                  <div key={item.id} className="space-y-1 rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm">
                    <p><span className="text-white/45">Event</span> · {item.event}</p>
                    <p><span className="text-white/45">Venue</span> · {item.venue}</p>
                    <p><span className="text-white/45">Date</span> · {item.date}</p>
                    <p><span className="text-white/45">Time</span> · {item.time}</p>
                    <p><span className="text-white/45">Experience</span> · {item.experience}</p>
                    <p><span className="text-white/45">Guests</span> · {item.guests}</p>
                    {item.fareLabel ? <p><span className="text-white/45">Fare</span> · {item.fareLabel}{item.quantity > 1 ? ` · ${item.quantity} bookings` : ""}</p> : null}
                    {item.drink ? <p><span className="text-white/45">Drink</span> · {item.drink}</p> : null}
                    {item.group ? <p><span className="text-white/45">Plus-one</span> · {item.group}</p> : null}
                    {item.included ? <p><span className="text-white/45">Included</span> · {item.included}</p> : null}
                    {item.extras ? <p><span className="text-white/45">Extras (separate)</span> · {item.extras}</p> : null}
                  </div>
                ))}
              </div>
            </div>
            {needsPlusOne ? (
              <div className="mt-4 rounded-xl border border-white/10 bg-[#0D0D11] p-4">
                <p className="text-sm font-semibold">Plus-one gender</p>
                <p className="mt-2 text-sm leading-6 text-white/70">
                  This booking is for 2 people. Choose the gender of the guest you are bringing before payment.
                </p>
                <div className="mt-3 space-y-3">
                  {paying
                    .filter(
                      (item) =>
                        fixedPartySize(item.catalogSlug) == null &&
                        item.guestCount >= 2 &&
                        item.groupComposition !== "man" &&
                        item.groupComposition !== "woman",
                    )
                    .map((item) => (
                      <div key={item.id}>
                        <p className="text-xs text-white/55">{item.eventTitle || item.experienceName || "Booking"}</p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          {(["man", "woman"] as const).map((option) => (
                            <button
                              key={option}
                              type="button"
                              onClick={() => updateCartItem(item.id, { groupComposition: option })}
                              className="h-12 rounded-xl border border-white/15 text-sm font-semibold"
                            >
                              {option === "man" ? "Man" : "Woman"}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            ) : null}

            <div className="mt-7">
              <p className="text-sm font-semibold tracking-[0.08em]">TOTAL</p>
              <div className="mt-3 rounded-xl border border-white/10 bg-[#0D0D11] p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-white/45">Subtotal</p>
                  <p className="text-sm">{serverTotal != null ? dollars(quote?.subtotalCents ?? serverTotal) : "—"}</p>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <p className="text-sm text-white/45">Fees</p>
                  <p className="text-sm">{serverTotal != null ? dollars(quote?.feeCents ?? 0) : "—"}</p>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
                  <p className="font-semibold uppercase tracking-[0.08em]">Total</p>
                  <p className="text-2xl font-semibold">{serverTotal != null ? dollars(serverTotal) : "—"}</p>
                </div>
                <p className="mt-3 text-sm leading-6 text-white/70">
                  {stripeMode === "live"
                    ? "You pay this server total next on Stripe live checkout. Listed inclusions are in the price. Venue extras are separate and are not charged here."
                    : "You pay this server total next. Listed inclusions are in the price. Venue extras are separate and are not charged here. Stripe test mode — this is not a live charge."}
                </p>
                {priceChanges.length > 0 ? (
                  <div className="mt-3 space-y-2 rounded-xl border border-[#FF2D78]/40 bg-[#FF2D78]/10 px-3 py-3">
                    {priceChanges.map((change) => (
                      <p key={change} className="text-sm leading-6 text-white">
                        {change}
                      </p>
                    ))}
                    <label className="mt-1 flex min-h-11 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={changeAck}
                        onChange={() => setChangeAck((current) => !current)}
                        className="mt-0.5 h-5 w-5 shrink-0"
                      />
                      <span className="text-sm leading-5">Continue at the updated price</span>
                    </label>
                  </div>
                ) : null}
                {quoteError ? <p className="mt-3 text-sm text-[#FF6FA6]">{quoteError}</p> : null}
              </div>
            </div>

            {showArrivalIdNotice ? (
              <div className="mt-7 rounded-xl border border-white/10 bg-[#0D0D11] p-4">
                <p className="text-sm font-semibold">Age &amp; ID</p>
                <p className="mt-2 text-sm leading-6 text-white/70">{CHECKOUT_AGE_ID_NOTICE}</p>
                <p className="mt-2 text-sm leading-6 text-white/55">
                  Payment confirms your booking request only. It does not confirm a table or venue reservation.
                </p>
              </div>
            ) : null}

            <div className="mt-7">
              <p className="text-sm font-semibold tracking-[0.08em]">CONTACT</p>
              <div className="mt-3 rounded-xl border border-white/10 bg-[#0D0D11] p-4">
                <label className="block">
                  <span className="text-xs text-white/55">Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center" })}
                    placeholder="Your name"
                    autoComplete="name"
                    required
                      className="mt-1 h-12 w-full rounded-xl border border-white/15 bg-white px-4 text-base text-[#09090D] outline-none placeholder:text-black/35"
                  />
                </label>
                <label className="mt-3 block">
                  <span className="text-xs text-white/55">Mobile number</span>
                  <div className="mt-1 flex gap-2">
                    <select
                      value={countryCode}
                      onChange={(event) => setCountryCode(event.target.value)}
                      aria-label="Country code"
                      className="h-12 w-24 shrink-0 rounded-xl border border-white/15 bg-white px-2 text-base text-[#09090D]"
                    >
                      {["+1", "+44", "+52", "+57", "+55", "+33", "+34", "+49", "+91", "+971", "+61"].map((code) => (
                        <option key={code} value={code}>{code}</option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center" })}
                      placeholder="Mobile number"
                      autoComplete="tel-national"
                      required
                      className="h-12 min-w-0 flex-1 rounded-xl border border-white/15 bg-white px-4 text-base text-[#09090D] outline-none placeholder:text-black/35"
                    />
                  </div>
                </label>
                <label className="mt-3 flex min-h-11 items-start gap-3">
                  <input
                    type="checkbox"
                    checked={smsConsent}
                    onChange={() => setSmsConsent((current) => !current)}
                    className="mt-0.5 h-6 w-6 shrink-0"
                  />
                  <span className="text-xs leading-5 text-white/70">I agree to receive booking-related texts at this number. Message frequency varies. Reply STOP to opt out.</span>
                </label>
                <p className="mt-3 text-xs text-white/55">Email</p>
                <p className="mt-1 text-sm">{contact?.email || "Signed-in email"}</p>
              </div>
            </div>

            <div className="mt-7">
              <p className="text-sm font-semibold tracking-[0.08em]">TERMS &amp; CONDITIONS</p>
              <div className="mt-3 rounded-xl border border-white/10 bg-[#0D0D11] p-4">
                <ul className="space-y-2 text-sm">
                  {CHECKOUT_POLICY_LINKS.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className="underline underline-offset-2">
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs leading-5 text-white/45">Package version {CHECKOUT_TERMS_VERSION}</p>
              </div>
              <div className="mt-3 space-y-2">
                {CHECKOUT_POLICY_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex min-h-11 items-start gap-3 rounded-xl border border-white/10 bg-[#0D0D11] p-4"
                  >
                    <input
                      type="checkbox"
                      checked={acks[item.key] === true}
                      onChange={() => toggleAck(item.key)}
                      className="mt-0.5 h-6 w-6 shrink-0"
                    />
                    <span className="text-xs leading-5">
                      {item.label}
                      {item.href && item.hrefLabel ? (
                        <>
                          {" "}
                          <Link href={item.href} className="underline underline-offset-2">
                            {item.hrefLabel}
                          </Link>
                        </>
                      ) : null}
                      {item.secondaryHref && item.secondaryHrefLabel ? (
                        <>
                          {" · "}
                          <Link href={item.secondaryHref} className="underline underline-offset-2">
                            {item.secondaryHrefLabel}
                          </Link>
                        </>
                      ) : null}
                      <span className="mt-1 block text-[10px] text-white/35">Policy {item.versionId}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <p className="mt-5 text-[10px] leading-5 text-white/35">
              <Link href="/profile/support" className="underline">Contact support</Link> before you pay if you have questions.
            </p>
            {error ? <p className="mt-4 text-sm text-[#FF6FA6]">{error}</p> : null}
            {error?.toLowerCase().includes("email") ? (
              <button type="button" onClick={() => router.push("/profile/email")} className="mt-3 text-sm text-white underline">
                Finish email confirmation
              </button>
            ) : null}
          </>
        ) : null}
      </section>

      {ready && paying.length > 0 ? (
        <div className="fixed left-0 right-0 z-30 border-t border-white/10 bg-[#09090D] px-4 py-3" style={{ bottom: `calc(${CUSTOMER_NAV_OFFSET} + var(--wm-keyboard, 0px))` }}>
          <div className="mx-auto max-w-md">
            <button
              type="button"
              onClick={() => void confirmBooking()}
              disabled={!canPay}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] px-5 text-sm font-semibold uppercase tracking-[0.08em] text-white disabled:opacity-40"
            >
              <span>{loading ? "Opening payment..." : "Confirm and Pay"}</span>
            </button>
            <p className="mt-2 text-center text-[11px] leading-4 text-white/45">
              {termsReady
                ? stripeMode === "live"
                  ? "The next page is Stripe live Checkout. Card, Apple Pay, and Google Pay show there when this phone and the payment account support them."
                  : "The next page is Stripe. Card, Apple Pay, and Google Pay show there when this phone and the payment account support them. Test mode — not a live charge."
                : "Check every Terms & Conditions item to continue to payment."}
            </p>
          </div>
        </div>
      ) : null}
      <CustomerNav />
    </main>
  );
}
