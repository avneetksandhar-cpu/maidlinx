"use client";

import { BookingStep } from "@/features/experience/BookingStep";
import { HOUSE_BOTTLE_DISCLAIMER } from "@/lib/catalog/bottle-disclaimer";
import { usePackageNight } from "@/features/experience/package-slides";
import { addCartItem, newCartItemId } from "@/lib/cart/store";
import { experienceLineCharge } from "@/lib/catalog/pricing";
import { CHECKOUT_AGE_ID_NOTICE, experienceRequiresArrivalId } from "@/lib/orders/terms";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

function DrinkStep() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const eventId = String(params.id ?? "");
  const guests = searchParams.get("guests") || "";
  const group = searchParams.get("group") || "";
  const guestCount = Number(guests);
  const plusOneGender: "man" | "woman" | null =
    group === "man" || group === "woman" ? group : null;
  const { products, night, ready } = usePackageNight(eventId);
  const product = products[0] ?? null;
  const slug = product?.slug ?? night?.catalogSlug ?? searchParams.get("slug") ?? "";
  const startsAt = searchParams.get("startsAt") || night?.startsAt || "";
  const [drink, setDrink] = useState(searchParams.get("drink") || "");

  useEffect(() => {
    if (!ready || !product) return;
    if (!Number.isInteger(guestCount) || guestCount < 1 || (guestCount === 2 && !plusOneGender)) {
      const back = new URLSearchParams();
      if (slug) back.set("slug", slug);
      if (startsAt) back.set("startsAt", startsAt);
      router.replace(`/experience/${eventId}/package/guests?${back.toString()}`);
      return;
    }
    if (product.drinkOptions.length > 0) return;
    // No drink step needed — go straight to payment with cart line.
    const item = {
      id: newCartItemId(),
      kind: "wingman_experience" as const,
      catalogSlug: product.slug,
      eventId,
      drinkOption: null,
      guestCount,
      groupComposition: guestCount === 2 ? plusOneGender : null,
      quantity: 1,
      experienceName: product.name,
      eventTitle: night?.title ?? null,
      venueName: night?.venue ?? "Miami",
      startsAt: startsAt || null,
      timezone: "America/New_York",
      clientAmountCents: experienceLineCharge(
        { slug: product.slug, priceCents: product.priceCents, priceType: product.priceType },
        guestCount,
      ).lineCents,
    };
    addCartItem(item, { merge: true });
    router.replace(`/checkout?item=${encodeURIComponent(item.id)}`);
  }, [eventId, guestCount, night, plusOneGender, product, ready, router, slug, startsAt]);

  const guestsBack = new URLSearchParams();
  guestsBack.set("slug", slug);
  if (guests) guestsBack.set("guests", guests);
  if (group) guestsBack.set("group", group);
  if (startsAt) guestsBack.set("startsAt", startsAt);

  function goToPayment(selected: string) {
    if (!product || !Number.isInteger(guestCount) || guestCount < 1 || !selected) return;
    if (guestCount === 2 && !plusOneGender) return;
    const item = {
      id: newCartItemId(),
      kind: "wingman_experience" as const,
      catalogSlug: product.slug,
      eventId,
      drinkOption: selected,
      guestCount,
      groupComposition: guestCount === 2 ? plusOneGender : null,
      quantity: 1,
      experienceName: product.name,
      eventTitle: night?.title ?? null,
      venueName: night?.venue ?? "Miami",
      startsAt: startsAt || night?.startsAt || null,
      timezone: "America/New_York",
      clientAmountCents: experienceLineCharge(
        { slug: product.slug, priceCents: product.priceCents, priceType: product.priceType },
        guestCount,
      ).lineCents,
    };
    addCartItem(item, { merge: true });
    router.push(`/checkout?item=${encodeURIComponent(item.id)}`);
  }

  return (
    <BookingStep
      title="Which drink?"
      lede="Choose one liquor type. The house selects the bottle."
      step={4}
      onBack={() => router.push(`/experience/${eventId}/package/guests?${guestsBack.toString()}`)}
    >
      {!ready ? <p className="text-sm text-white/55">Loading</p> : null}
      {product ? (
        <div>
          <div className="grid gap-2">
            {product.drinkOptions.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDrink(option)}
                className={`h-12 rounded-xl border text-sm font-semibold ${drink === option ? "border-[#FF1478] bg-[#FF1478] text-white" : "border-white/15 text-white"}`}
              >
                {option}
              </button>
            ))}
          </div>
          <p className="mt-4 text-sm leading-6 text-white/70">{HOUSE_BOTTLE_DISCLAIMER}</p>
          {experienceRequiresArrivalId(product.slug) ? (
            <p className="mt-3 text-sm leading-6 text-white/70">{CHECKOUT_AGE_ID_NOTICE}</p>
          ) : null}
          <button
            type="button"
            disabled={!drink}
            onClick={() => goToPayment(drink)}
            className="mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold text-white disabled:opacity-40"
          >
            Continue to Payment
          </button>
        </div>
      ) : null}
    </BookingStep>
  );
}

export default function DrinkPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#09090D]" />}>
      <DrinkStep />
    </Suspense>
  );
}
