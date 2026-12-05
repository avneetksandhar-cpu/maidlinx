"use client";

import { CustomerLegalFooter, CustomerNav, CUSTOMER_NAV_OFFSET, CUSTOMER_PAGE_PADDING, CUSTOMER_PAYBAR_PADDING } from "@/components/layout/CustomerNav";
import { HomeMenuButton } from "@/components/layout/HomeMenu";
import { useKeyboardInset } from "@/components/ui/useKeyboardInset";
import { readPartyNotice } from "@/lib/cart/party";
import { bookingStepBackHref, cartBackItem } from "@/lib/cart/return-step";
import { cartQuantity, loadCart, removeCartItem, setCartQuantity } from "@/lib/cart/store";
import { useHydratedCart } from "@/lib/cart/use-cart";
import { HOUSE_BOTTLE_DISCLAIMER, mentionsLiquorType } from "@/lib/catalog/bottle-disclaimer";
import { experiencePhotoAlt, experiencePhotoSrc, isExperienceSlug } from "@/lib/catalog/photos";
import { cartLineCharge, dollarsFromCents } from "@/lib/catalog/pricing";
import type { CartItemInput, CatalogProduct } from "@/lib/catalog/types";
import { PhotoFallback } from "@/components/ui/PhotoFallback";
import { listingPhoto } from "@/lib/photos/listing";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import Image from "next/image";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

function dollars(cents: number) {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  });
}

export function CartScreen() {
  useKeyboardInset();
  const router = useRouter();
  const search = useSearchParams();
  const { items, ready } = useHydratedCart();
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [quoteLines, setQuoteLines] = useState<Record<string, number>>({});
  const [quoteTotal, setQuoteTotal] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [partyNotice, setPartyNotice] = useState<string | null>(null);
  const [quoteTick, setQuoteTick] = useState(0);
  useLiveCatalog(() => setQuoteTick((value) => value + 1));

  useEffect(() => {
    if (!ready) return;
    setPartyNotice(readPartyNotice());
  }, [ready, items]);

  useEffect(() => {
    void fetch("/api/catalog")
      .then((response) => (response.ok ? response.json() : { products: [] }))
      .then((payload: { products?: CatalogProduct[] }) => setProducts(payload.products ?? []))
      .catch(() => setProducts([]));
  }, []);

  // Server quote keeps cart totals identical to Stripe checkout amounts.
  useEffect(() => {
    if (!ready || items.length === 0) {
      setQuoteLines({});
      setQuoteTotal(null);
      return;
    }
    const handle = window.setTimeout(() => {
      void fetch("/api/cart/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      })
        .then(async (response) => {
          const payload = (await response.json()) as {
            lines?: Array<{ id: string; lineTotalCents?: number }>;
            totalCents?: number;
          };
          if (!response.ok || payload.totalCents == null) {
            setQuoteLines({});
            setQuoteTotal(null);
            return;
          }
          const next: Record<string, number> = {};
          for (const line of payload.lines ?? []) {
            if (line.lineTotalCents != null) next[line.id] = line.lineTotalCents;
          }
          setQuoteLines(next);
          setQuoteTotal(payload.totalCents);
        })
        .catch(() => {
          setQuoteLines({});
          setQuoteTotal(null);
        });
    }, 150);
    return () => window.clearTimeout(handle);
  }, [items, ready, quoteTick]);

  const priced = useMemo(
    () =>
      items.map((item) => {
        const product =
          item.kind === "wingman_experience"
            ? products.find((row) => row.slug === item.catalogSlug && row.active) ?? null
            : null;
        const quantity = cartQuantity(item);
        const charge = product ? cartLineCharge(product, item) : null;
        const quoted = quoteLines[item.id];
        return {
          ...item,
          quantity,
          title: lineTitle(item, product),
          detail: lineDetail(item),
          included: product?.includedCopy ?? null,
          extras: product?.extrasCopy ?? null,
          fareLabel: charge?.label ?? null,
          lineTotal: quoted ?? charge?.totalCents ?? null,
        };
      }),
    [items, products, quoteLines],
  );

  async function continueToCheckout() {
    if (checking) return;
    setChecking(true);
    try {
      const response = await fetch("/api/auth/me");
      if (response.ok) {
        router.push("/checkout");
        return;
      }
      router.push(`/auth?next=${encodeURIComponent("/checkout")}`);
    } catch {
      router.push(`/auth?next=${encodeURIComponent("/checkout")}`);
    } finally {
      setChecking(false);
    }
  }

  const pricedLines = priced.filter((item) => item.lineTotal != null);
  const localSubtotal = pricedLines.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0);
  const subtotal = quoteTotal ?? localSubtotal;
  const canTotal =
    priced.length > 0 && (quoteTotal != null || pricedLines.length === priced.length);

  useEffect(() => {
    if (!ready) return;
    const pay = search.get("pay");
    if (!pay) return;
    if (pay === "1") {
      router.replace("/checkout");
      return;
    }
    router.replace(`/checkout?item=${encodeURIComponent(pay)}`);
  }, [ready, router, search]);

  return (
    <main
      className="min-h-screen overflow-x-hidden bg-[#09090D] text-white"
      style={{ paddingBottom: ready && items.length > 0 ? CUSTOMER_PAYBAR_PADDING : CUSTOMER_PAGE_PADDING }}
    >
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#09090D]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-4">
          <button
            type="button"
            onClick={() => {
              const href = bookingStepBackHref(cartBackItem(loadCart(), search.get("item")));
              router.push(href ?? "/discover");
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]"
            aria-label="Back"
          >
            <ArrowLeft size={17} className="pointer-events-none" />
          </button>
          <div className="text-center">
            <p className="text-sm font-semibold">Your Cart ({items.length})</p>
            <p className="mt-0.5 text-[10px] text-white/35">
              {items.length} experience{items.length === 1 ? "" : "s"} · one payment
            </p>
          </div>
          <HomeMenuButton className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]" />
        </div>
      </header>
      <section className="mx-auto max-w-md px-4 pt-5">
        {search.get("cancelled") ? (
          <p className="mb-4 text-sm text-white/55">Payment was cancelled. Nothing was charged.</p>
        ) : null}
        {partyNotice ? (
          <p className="mb-4 rounded-xl border border-[#FF1478]/40 bg-[#FF1478]/10 px-4 py-3 text-sm leading-6 text-white">
            {partyNotice}
          </p>
        ) : null}
        {!ready ? <div className="h-40 animate-pulse rounded-2xl bg-white/[0.06]" aria-hidden /> : null}
        {ready && items.length === 0 ? (
          <div className="py-24 text-center">
            <Image src="/wingmanlogopng.png" alt="Wingman" width={58} height={58} className="mx-auto opacity-60" />
            <h1 className="mt-5 text-xl font-semibold">Your cart is empty.</h1>
            <p className="mt-2 text-sm text-[#A7A7AD]">Your next Miami night starts here.</p>
            <button
              type="button"
              onClick={() => router.push("/discover")}
              className="mt-6 h-12 rounded-xl bg-[#FF1478] px-5 text-sm font-semibold"
            >
              Explore Miami
            </button>
          </div>
        ) : null}
        {ready && items.length > 0 ? (
          <>
            <div className="space-y-3">
              {priced.map((item) => (
                <article key={item.id} className="rounded-2xl border border-white/10 bg-[#0D0D11] p-4">
                  <div className="flex gap-3">
                    <CartThumb venue={item.venueName} kind={item.kind} catalogSlug={item.catalogSlug} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1 text-sm">
                          <p><span className="text-white/45">Event</span> · {item.eventTitle || item.title}</p>
                          <p><span className="text-white/45">Venue</span> · {item.venueName || "Miami"}</p>
                          <p><span className="text-white/45">Date</span> · {miamiPart(item.startsAt, "date")}</p>
                          <p><span className="text-white/45">Time</span> · {miamiPart(item.startsAt, "time")}</p>
                          <p><span className="text-white/45">Experience</span> · {item.experienceName || "Wingman"}</p>
                          <p><span className="text-white/45">Guests</span> · {item.guestCount}</p>
                          {item.fareLabel ? <p><span className="text-white/45">Fare</span> · {item.fareLabel}{item.quantity > 1 ? ` · ${item.quantity} bookings` : ""}</p> : null}
                          <p><span className="text-white/45">Options</span> · {item.drinkOption || "None"}</p>
                          {item.groupComposition === "man" || item.groupComposition === "woman" ? <p><span className="text-white/45">Plus-one</span> · {item.groupComposition === "man" ? "Man" : "Woman"}</p> : null}
                          {mentionsLiquorType(item.drinkOption) ? <p className="pt-2 text-sm leading-6 text-white/70">{HOUSE_BOTTLE_DISCLAIMER}</p> : null}
                          {item.included ? <p><span className="text-white/45">Included</span> · {item.included}</p> : null}
                          {item.extras ? <p><span className="text-white/45">Extras</span> · {item.extras}</p> : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeCartItem(item.id)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 text-white"
                          aria-label={`Remove ${item.eventTitle || item.title}`}
                        >
                          <Trash2 size={16} className="pointer-events-none" />
                        </button>
                      </div>
                      <div className="mt-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-sm">
                          <button type="button" onClick={() => setCartQuantity(item.id, item.quantity - 1)} className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15" aria-label="Decrease quantity">−</button>
                          <span className="min-w-6 text-center">{item.quantity}</span>
                          <button type="button" onClick={() => {
                            // Party model: one account, max self + one guest across bookings of this line.
                            if (item.guestCount * (item.quantity + 1) > 2) return;
                            setCartQuantity(item.id, item.quantity + 1);
                          }} className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15" aria-label="Increase quantity">+</button>
                        </div>
                        <p className="font-semibold">{item.lineTotal != null ? dollarsFromCents(item.lineTotal) : "On the reservation"}</p>
                      </div>
                      {item.eventId ? (
                        <button type="button" onClick={() => router.push(`/experience/${item.eventId}`)} className="mt-3 h-11 text-sm font-semibold text-[#FF6FA6]">
                          Edit
                        </button>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <button
              type="button"
              onClick={() => router.push("/discover")}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0D0D11] py-4 text-sm text-white/70"
            >
              <Plus size={16} />
              Add another night
            </button>

            <div className="mt-6 rounded-2xl border border-white/10 bg-[#0D0D11] p-4">
              <p className="text-sm font-semibold">Payment</p>
              <div className="mt-4 space-y-3 text-sm">
                <SummaryRow label="Subtotal" value={canTotal ? dollars(subtotal) : "Priced at checkout"} />
                <SummaryRow label="Fees" value={canTotal ? dollars(0) : "Priced at checkout"} />
              </div>
              <div className="mt-4 border-t border-white/10 pt-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Estimated</span>
                  <span className="text-2xl font-semibold">{canTotal ? dollars(subtotal) : "—"}</span>
                </div>
              </div>
              <p className="mt-3 text-xs leading-5 text-white/35">
                Checkout charges the server total for every item in this cart. Listed inclusions are in the price. Venue extras are separate and are not charged twice.
              </p>
            </div>
          </>
        ) : null}
        <CustomerLegalFooter />
      </section>

      {ready && items.length > 0 ? (
        <div className="fixed left-0 right-0 z-30 border-t border-white/10 bg-[#09090D]/95 px-4 py-3 backdrop-blur-xl" style={{ bottom: `calc(${CUSTOMER_NAV_OFFSET} + var(--wm-keyboard, 0px))` }}>
          <div className="mx-auto max-w-md">
            <button
              type="button"
              onClick={() => void continueToCheckout()}
              disabled={checking}
              className="flex h-12 w-full items-center justify-between rounded-xl bg-[#FF1478] px-5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
            >
              <span>{checking ? "Checking..." : "Continue to Checkout"}</span>
              <span>{canTotal ? dollars(subtotal) : ""}</span>
            </button>
          </div>
        </div>
      ) : null}
      <CustomerNav />
    </main>
  );
}

function miamiPart(value: string | null | undefined, part: "date" | "time") {
  if (!value) return "On the reservation";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "On the reservation";
  return part === "date"
    ? date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" })
    : date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}

function lineTitle(item: CartItemInput, product: CatalogProduct | null) {
  const venue = item.venueName?.trim();
  if (item.kind === "vip_table") return [venue, item.experienceName || "VIP Table"].filter(Boolean).join(" · ");
  const name = product?.name || item.experienceName || "Wingman";
  return [venue, `${name} Experience`].filter(Boolean).join(" · ");
}

function lineDetail(item: CartItemInput) {
  const when = item.startsAt ? formatWhen(item.startsAt) : "";
  const type = item.kind === "vip_table" ? "VIP Table" : "Wingman Experience";
  const drink = item.drinkOption ? item.drinkOption : "";
  const guests = `${item.guestCount} guest${item.guestCount === 1 ? "" : "s"}`;
  return [type, when, drink, guests].filter(Boolean).join(" · ");
}

function CartThumb({
  venue,
  kind,
  catalogSlug,
}: {
  venue?: string | null;
  kind: CartItemInput["kind"];
  catalogSlug?: string | null;
}) {
  const photo = listingPhoto({
    id: venue || kind,
    venue: venue || "",
    kind,
  });
  const categorySrc = isExperienceSlug(catalogSlug ?? "") ? experiencePhotoSrc(catalogSlug as string) : null;
  const src = photo.src || categorySrc;
  if (src) {
    return (
      <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-[#111115]">
        <PhotoFallback
          src={src}
          alt={photo.src ? photo.alt || venue || "Wingman" : experiencePhotoAlt(catalogSlug as string)}
          hideLabel
        />
      </div>
    );
  }
  return (
    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white">
      {kind === "wingman_experience" ? <Image src="/wingmanlogopng.png" alt="" width={38} height={38} /> : <span className="text-lg text-black">VIP</span>}
    </div>
  );
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });
}

function SummaryRow({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-white/45">{label}</span>
      <span className={muted ? "text-right text-xs text-white/30" : "text-white/70"}>{value}</span>
    </div>
  );
}
