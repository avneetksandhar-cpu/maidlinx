"use client";

import { BookingStep } from "@/features/experience/BookingStep";
import { dollars, guestFareChoices, usePackageNight } from "@/features/experience/package-slides";
import { addCartItem, newCartItemId } from "@/lib/cart/store";
import { fixedPartySize, partySizeWords } from "@/lib/catalog/party-size";
import { experienceLineCharge, productChargesPerGuest } from "@/lib/catalog/pricing";
import { miamiSlotLabel, schedulePriceLine } from "@/lib/events/availability";
import { CHECKOUT_AGE_ID_NOTICE, experienceRequiresArrivalId } from "@/lib/orders/terms";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { SURVEY_KEY } from "@/lib/search/survey";
import { Suspense, useEffect, useState } from "react";

function GuestStep() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const eventId = String(params.id ?? "");
  const { products, night, ready } = usePackageNight(eventId);
  const product = products[0] ?? null;
  const slug = product?.slug ?? night?.catalogSlug ?? searchParams.get("slug") ?? "";
  const fixed = fixedPartySize(slug);
  const chosenStart = searchParams.get("startsAt");
  const choices = product && fixed == null ? guestFareChoices(product) : [];
  const fromQuery = Number(searchParams.get("guests"));
  const groupQuery = searchParams.get("group");
  const [guestCount, setGuestCount] = useState<number | null>(
    fromQuery === 1 || fromQuery === 2 ? fromQuery : null,
  );
  const [plusOneGender, setPlusOneGender] = useState<"man" | "woman" | null>(
    groupQuery === "man" || groupQuery === "woman" ? groupQuery : null,
  );

  useEffect(() => {
    if (fixed == null) return;
    setGuestCount(fixed);
    if (fixed < 2) setPlusOneGender(null);
  }, [fixed]);

  // Prefill from the Search guided flow (Just me / plus one + plus-one gender) when the URL has no choice.
  useEffect(() => {
    if (fixed != null) return;
    if (fromQuery === 1 || fromQuery === 2) return;
    try {
      const raw = sessionStorage.getItem(SURVEY_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { groupSize?: string; plusOneGender?: string };
      if (saved.groupSize === "1") setGuestCount((current) => current ?? 1);
      if (saved.groupSize === "2") {
        setGuestCount((current) => current ?? 2);
        if (saved.plusOneGender === "man" || saved.plusOneGender === "woman") {
          const gender = saved.plusOneGender;
          setPlusOneGender((current) => current ?? gender);
        }
      }
    } catch {
      /* ignore unreadable survey */
    }
  }, [fixed, fromQuery]);

  function selectGuests(value: number) {
    setGuestCount(value);
    if (value < 2) setPlusOneGender(null);
  }

  function continueNext() {
    const count = fixed ?? guestCount;
    if (!product || count == null) return;
    if (fixed == null && count === 2 && !plusOneGender) return;

    const next = new URLSearchParams();
    next.set("slug", product.slug);
    next.set("guests", String(count));
    if (fixed == null && count === 2 && plusOneGender) next.set("group", plusOneGender);
    if (chosenStart) next.set("startsAt", chosenStart);

    // Nightclub still asks Tequila, Vodka, or Cognac. Other fares have no drink list.
    if (product.drinkOptions.length > 0) {
      router.push(`/experience/${eventId}/package/drink?${next.toString()}`);
      return;
    }

    const item = {
      id: newCartItemId(),
      kind: "wingman_experience" as const,
      catalogSlug: product.slug,
      eventId,
      drinkOption: null,
      guestCount: count,
      groupComposition: fixed == null && count === 2 ? plusOneGender : null,
      quantity: 1,
      experienceName: product.name,
      eventTitle: night?.title ?? null,
      venueName: night?.venue ?? "Miami",
      startsAt: chosenStart || night?.startsAt,
      timezone: "America/New_York",
      clientAmountCents: experienceLineCharge(
        { slug: product.slug, priceCents: product.priceCents, priceType: product.priceType },
        count,
      ).lineCents,
    };
    addCartItem(item, { merge: true });
    router.push(`/checkout?item=${encodeURIComponent(item.id)}`);
  }

  const venueNote = product?.slug === "nightclub" ? " This venue holds 5 people across bookings." : "";
  const lede = product
    ? fixed != null
      ? `${dollars(product.priceCents)} total for this booking. Party size is ${partySizeWords(fixed)}.${venueNote} Extras are separate.`
      : `${
          productChargesPerGuest(product)
            ? `Each person pays ${dollars(product.priceCents)}.`
            : `${dollars(product.priceCents)} per booking, flat — the same for up to 2 people.`
        } Book for yourself, or bring one guest (up to 2 people).${venueNote} Extras are separate.`
    : undefined;

  const partyCount = fixed ?? guestCount;
  const canContinue =
    product &&
    partyCount != null &&
    (fixed != null || partyCount === 1 || (partyCount === 2 && plusOneGender != null));
  const whenLabel = miamiSlotLabel(chosenStart);
  const totalLine = product
    ? schedulePriceLine({
        cents: product.priceCents,
        perPerson: productChargesPerGuest(product),
        maxGuests: product.maxGuests ?? 2,
        partySize: fixed,
      })
    : "";

  return (
    <BookingStep
      title={fixed != null ? "Party size" : "Who's coming?"}
      lede={lede}
      step={3}
      onBack={() => {
        const query = new URLSearchParams();
        if (slug) query.set("slug", slug);
        if (chosenStart) query.set("startsAt", chosenStart);
        router.push(`/experience/${eventId}/when?${query.toString()}`);
      }}
    >
      {!ready ? <p className="text-sm text-white/55">Loading</p> : null}
      {ready && !product ? (
        <div>
          <p className="text-sm font-semibold">Wingman experiences are not available yet.</p>
          <button type="button" onClick={() => router.push("/discover")} className="mt-4 flex h-12 w-full items-center justify-center rounded-xl border border-white/15 text-sm font-semibold">
            Back to Discover
          </button>
        </div>
      ) : null}
      {product ? (
        <div className="mb-4 rounded-2xl border border-white/15 bg-[#111111] px-4 py-3">
          <p className="text-[13px] text-white/55">{night?.title || "Experience"}</p>
          {whenLabel ? <p className="mt-1 text-[15px] font-semibold">{whenLabel}</p> : null}
          {totalLine ? <p className="mt-1 text-[15px]">{totalLine}</p> : null}
        </div>
      ) : null}
      {product && fixed != null ? (
        <p className="rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold">
          {partySizeWords(fixed)} per booking
        </p>
      ) : null}
      {product && fixed == null ? (
        <div className="space-y-2">
          {choices.map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => selectGuests(option.value)}
              className={`flex h-12 w-full items-center justify-between rounded-xl border px-4 text-sm font-semibold ${guestCount === option.value ? "border-[#FF1478] bg-[#FF1478] text-white" : "border-white/15 text-white"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
      {product && fixed == null && partyCount === 2 ? (
        <div className="mt-6">
          <p className="text-sm font-semibold">Plus-one gender</p>
          <p className="mt-2 text-xs leading-5 text-white/55">
            Your gender comes from your Wingman account. Choose the gender of the guest you are bringing.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(["man", "woman"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setPlusOneGender(option)}
                className={`h-12 rounded-xl border text-sm font-semibold ${plusOneGender === option ? "border-[#FF1478] bg-[#FF1478] text-white" : "border-white/15 text-white"}`}
              >
                {option === "man" ? "Man" : "Woman"}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {product && experienceRequiresArrivalId(product.slug) ? (
        <p className="mt-5 text-sm leading-6 text-white/70">{CHECKOUT_AGE_ID_NOTICE}</p>
      ) : null}
      {canContinue ? (
        <button type="button" onClick={continueNext} className="mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold text-white">
          {product && product.drinkOptions.length > 0 ? "Continue" : "Continue to Payment"}
        </button>
      ) : null}
    </BookingStep>
  );
}

export default function GuestsPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#09090D]" />}>
      <GuestStep />
    </Suspense>
  );
}
