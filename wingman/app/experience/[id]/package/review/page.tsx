"use client";

import { BookingStep } from "@/features/experience/BookingStep";
import { dollars, usePackageNight } from "@/features/experience/package-slides";
import { addCartItem, newCartItemId } from "@/lib/cart/store";
import { HOUSE_BOTTLE_DISCLAIMER, mentionsLiquorType } from "@/lib/catalog/bottle-disclaimer";
import { fixedPartySize, partySizeWords } from "@/lib/catalog/party-size";
import { guestFareLabel, experienceLineCharge } from "@/lib/catalog/pricing";
import { CHECKOUT_AGE_ID_NOTICE, experienceRequiresArrivalId } from "@/lib/orders/terms";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

/** Legacy review URL — prefer guests/drink → payment. Kept for old links. */
function ReviewStep() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const eventId = String(params.id ?? "");
  const guests = Number(searchParams.get("guests"));
  const groupParam = searchParams.get("group");
  const plusOneGender: "man" | "woman" | null =
    groupParam === "man" || groupParam === "woman" ? groupParam : null;
  const drink = searchParams.get("drink") || "";
  const { products, night, ready } = usePackageNight(eventId);
  const product = products[0] ?? null;
  const slug = product?.slug ?? night?.catalogSlug ?? searchParams.get("slug") ?? "";
  const [totalCents, setTotalCents] = useState<number | null>(null);
  const [quoteError, setQuoteError] = useState("");

  const requestedGuests = Number.isInteger(guests) && guests > 0 ? guests : 0;
  const fixed = fixedPartySize(slug);
  const guestCount = fixed ?? requestedGuests;
  const partyAdjusted = fixed != null && requestedGuests > 0 && requestedGuests !== fixed;
  const needsPlusOneGender = fixed == null && guestCount === 2;
  const partyReady = guestCount > 0 && (!needsPlusOneGender || plusOneGender != null);
  const charge = product && guestCount ? experienceLineCharge(product, guestCount) : null;
  const fare = charge ? guestFareLabel(charge) : null;
  const needsDrink = Boolean(product && product.drinkOptions.length > 0 && !product.drinkOptions.includes(drink));

  useEffect(() => {
    if (!product || !partyReady || needsDrink) return;
    const item = {
      id: "review",
      kind: "wingman_experience" as const,
      catalogSlug: product.slug,
      eventId,
      drinkOption: drink || null,
      guestCount,
      groupComposition: needsPlusOneGender ? plusOneGender : null,
      quantity: 1,
      experienceName: product.name,
      eventTitle: night?.title ?? null,
      venueName: night?.venue ?? "Miami",
      startsAt: night?.startsAt,
    };
    void fetch("/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [item] }),
    })
      .then(async (response) => {
        const payload = (await response.json()) as { totalCents?: number; error?: string };
        if (!response.ok || payload.totalCents == null) {
          setTotalCents(null);
          setQuoteError(payload.error || "Could not price this booking.");
          return;
        }
        setQuoteError("");
        setTotalCents(payload.totalCents);
      })
      .catch(() => setQuoteError("Could not price this booking."));
  }, [drink, eventId, needsDrink, needsPlusOneGender, night, partyReady, plusOneGender, product, guestCount]);

  function cartItem() {
    if (!product || !partyReady || needsDrink) return null;
    return {
      id: newCartItemId(),
      kind: "wingman_experience" as const,
      catalogSlug: product.slug,
      eventId,
      drinkOption: drink || null,
      guestCount,
      groupComposition: needsPlusOneGender ? plusOneGender : null,
      quantity: 1,
      experienceName: product.name,
      eventTitle: night?.title ?? null,
      venueName: night?.venue ?? "Miami",
      startsAt: night?.startsAt,
      timezone: "America/New_York",
      clientAmountCents: experienceLineCharge(
        { slug: product.slug, priceCents: product.priceCents, priceType: product.priceType },
        guestCount,
      ).lineCents,
    };
  }

  function goToPayment() {
    const item = cartItem();
    if (!item || totalCents == null) return;
    addCartItem(item, { merge: true });
    router.push(`/checkout?item=${encodeURIComponent(item.id)}`);
  }

  const backQuery = new URLSearchParams();
  backQuery.set("slug", slug);
  if (guestCount) backQuery.set("guests", String(guestCount));
  if (plusOneGender) backQuery.set("group", plusOneGender);

  return (
    <BookingStep
      title="Review"
      lede="Confirm the total, then continue to payment. Terms are checked on the payment screen before Stripe."
      onBack={() => router.push(product && product.drinkOptions.length > 0
        ? `/experience/${eventId}/package/drink?${backQuery.toString()}${drink ? `&drink=${encodeURIComponent(drink)}` : ""}`
        : `/experience/${eventId}/package/guests?${backQuery.toString()}`)}
    >
      {!ready ? <p className="text-sm text-white/55">Loading</p> : null}
      {product && needsDrink ? <p className="text-sm text-white/70">Choose a drink before you pay.</p> : null}
      {product && !needsDrink && !partyReady ? (
        <p className="text-sm text-white/70">Choose who is coming before you pay.</p>
      ) : null}
      {product && !needsDrink && partyReady ? (
        <div className="space-y-4">
          <div className="space-y-1 rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm">
            <p><span className="text-white/45">Experience</span> · {product.name}</p>
            <p><span className="text-white/45">Event</span> · {night?.title || "Night"}</p>
            <p><span className="text-white/45">Venue</span> · {night?.venue || "Miami"}</p>
            <p><span className="text-white/45">Guests</span> · {guestCount}</p>
            {partyAdjusted && fixed != null ? (
              <p className="text-[#FF6FA6]">Party size updated to {partySizeWords(fixed)}.</p>
            ) : null}
            {plusOneGender ? (
              <p><span className="text-white/45">Plus-one</span> · {plusOneGender === "man" ? "Man" : "Woman"}</p>
            ) : null}
            {drink ? <p><span className="text-white/45">Drink</span> · {drink}</p> : null}
            {fare ? <p><span className="text-white/45">Fare</span> · {fare}</p> : <p><span className="text-white/45">Fare</span> · {dollars(product.priceCents)} total{fixed === 1 ? " · 1 guest" : " · up to 2 guests"}</p>}
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm leading-6">
            <p className="font-semibold">Included</p>
            <p className="mt-2 text-white/75">{product.includedCopy}</p>
            <p className="mt-4 font-semibold">Extras</p>
            <p className="mt-2 text-white/75">{product.extrasCopy}</p>
            <p className="mt-2 text-white/55">No separately priced extras are on this total.</p>
            {mentionsLiquorType(drink) ? <p className="mt-3 text-white/70">{HOUSE_BOTTLE_DISCLAIMER}</p> : null}
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0D0D11] p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold uppercase tracking-[0.08em]">Total</p>
              <p className="text-2xl font-semibold">{totalCents != null ? dollars(totalCents) : "—"}</p>
            </div>
            {quoteError ? <p className="mt-2 text-sm text-[#FF6FA6]">{quoteError}</p> : null}
          </div>
          {experienceRequiresArrivalId(product.slug) ? (
            <div className="rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm leading-6">
              <p className="font-semibold">Age &amp; ID</p>
              <p className="mt-2 text-white/75">{CHECKOUT_AGE_ID_NOTICE}</p>
              <p className="mt-2 text-white/55">
                Itemized Terms &amp; Conditions are checked on the payment screen before Stripe.
              </p>
            </div>
          ) : null}
          <button type="button" disabled={totalCents == null} onClick={goToPayment} className="flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold text-white disabled:opacity-40">
            Continue to Payment
          </button>
        </div>
      ) : null}
    </BookingStep>
  );
}

export default function ReviewPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#09090D]" />}>
      <ReviewStep />
    </Suspense>
  );
}
