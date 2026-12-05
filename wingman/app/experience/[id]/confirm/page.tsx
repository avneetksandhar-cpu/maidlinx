"use client";

import { BookingStep } from "@/features/experience/BookingStep";
import { dollars, usePackageNight } from "@/features/experience/package-slides";
import { PhotoFallback } from "@/components/ui/PhotoFallback";
import { formatShortDate } from "@/lib/booking-flow/dates";
import { fareUnitLabel, productChargesPerGuest } from "@/lib/catalog/pricing";
import { CHECKOUT_AGE_ID_NOTICE, experienceRequiresArrivalId } from "@/lib/orders/terms";
import { customerListingImage } from "@/lib/photos/listing";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

function ConfirmExperience() {
  const router = useRouter();
  const params = useParams();
  const eventId = String(params.id ?? "");
  const { products, night, ready } = usePackageNight(eventId);
  const product = products[0] ?? null;
  const slug = product?.slug ?? night?.catalogSlug ?? null;
  const [photo, setPhoto] = useState<string | null>(null);
  const [when, setWhen] = useState("");

  function loadPhoto() {
    void fetch(`/api/events/${eventId}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { event?: Record<string, unknown> } | null) => {
        const event = payload?.event;
        if (!event) return;
        const venue = String(event.venueName ?? "");
        const image = customerListingImage({
          venue,
          title: String(event.name ?? ""),
          eventImage: event.imageUrl ? String(event.imageUrl) : null,
          eventCredit: event.imageAttribution ? String(event.imageAttribution) : null,
          venuePhoto: event.venuePhoto ? String(event.venuePhoto) : null,
          venueId: event.venueId ? String(event.venueId) : null,
        });
        setPhoto(image?.src ?? null);
        const date = event.localDate ? formatShortDate(String(event.localDate)) : "";
        const time = String(event.localTimeText ?? "");
        setWhen([date, time].filter(Boolean).join(" · "));
      })
      .catch(() => undefined);
  }

  useEffect(() => {
    loadPhoto();
  }, [eventId]);

  useLiveCatalog(() => {
    loadPhoto();
  });

  const perPerson = product ? productChargesPerGuest(product) : true;
  const [fareOpen, setFareOpen] = useState(false);

  return (
    <BookingStep title="Confirm Experience" onBack={() => router.push(`/experience/${eventId}`)}>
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
        <div className="space-y-4">
          <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[#111115]">
            <PhotoFallback src={photo} alt={night?.title || product.name} hideLabel />
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm leading-6">
            <p className="text-base font-semibold">{product.name}</p>
            <p className="mt-1 text-white/75">{night?.title}</p>
            <p className="text-white/75">{night?.venue || "Miami"}</p>
            {when ? <p className="text-white/75">{when}</p> : null}
            <p className="mt-3 font-semibold">{fareUnitLabel(dollars(product.priceCents), perPerson, product.maxGuests ?? 2)}</p>
            {perPerson ? (
              <button type="button" onClick={() => setFareOpen(true)} className="mt-2 text-sm font-semibold text-[#FF6FA6] underline">
                What {dollars(product.priceCents)} gets you
              </button>
            ) : null}
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm leading-6">
            <p className="font-semibold">Included</p>
            <p className="mt-2 text-white/75">{product.includedCopy}</p>
            <p className="mt-4 font-semibold">Not included</p>
            <p className="mt-2 text-white/75">{product.extrasCopy}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm leading-6 text-white/75">
            A Wingman is assigned after payment when one is available for the full time. You do not choose the host.
          </div>
          {experienceRequiresArrivalId(product.slug) ? (
            <div className="rounded-xl border border-white/10 bg-[#0D0D11] p-4 text-sm leading-6 text-white/75">
              {CHECKOUT_AGE_ID_NOTICE}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (!slug) return;
              router.push(`/experience/${eventId}/package/guests?slug=${encodeURIComponent(slug)}`);
            }}
            className="flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold text-white"
          >
            Continue
          </button>
          {fareOpen ? (
            <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 px-4 pb-8" role="dialog" aria-modal="true" aria-labelledby="fare-title">
              <div className="max-h-[85dvh] w-full max-w-[430px] overflow-y-auto rounded-2xl bg-[#0D0D11] p-5 text-sm leading-6">
                <h2 id="fare-title" className="text-lg font-semibold">What {dollars(product.priceCents)} gets you</h2>
                <p className="mt-3 text-white/75">Enjoy Miami nightlife with an assigned Wingman who helps host your experience from arrival to the nightclub. Your Wingman assists with coordination, navigating the venue’s entry process, and making your night more enjoyable. You’ll also be able to select your preferred spirit — tequila, vodka, or cognac — as part of your booking preferences.</p>
                <p className="mt-3 text-white/75">Please Note: This is a hosted nightlife experience, not a private VIP table. Your drink preference does not guarantee a complimentary bottle or drink. Additional drinks, bottles, food, transportation, and upgrades are purchased separately.</p>
                <button type="button" onClick={() => setFareOpen(false)} className="mt-5 flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold">
                  Close
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </BookingStep>
  );
}

export default function ConfirmPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#09090D]" />}>
      <ConfirmExperience />
    </Suspense>
  );
}
