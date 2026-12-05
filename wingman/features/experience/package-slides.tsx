"use client";

import { experienceSlugForNight, nightAcceptsCheckout, type PlaceHint } from "@/lib/catalog/match-experience";
import {
  hasStoredExperiencePrice,
  isAgreedSlug,
  isPriceType,
  productChargesPerGuest,
  resolveListingPriceCents,
  type PriceType,
} from "@/lib/catalog/pricing";
import { resolveEventPriceType } from "@/lib/events/phase2";
import { customerListingTitle } from "@/lib/events/public-name";
import type { CatalogProduct } from "@/lib/catalog/types";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useEffect, useState } from "react";

export type PackageNight = {
  title: string;
  venue: string;
  startsAt: string | null;
  experiencePriceCents: number | null;
  experienceCurrency: string;
  catalogSlug: string | null;
  priceType: PriceType | null;
};

/**
 * Load the single Wingman experience that matches this night's category.
 * Query-string slugs cannot override the event — nightclub never shows dinner/yacht fares.
 */
export function usePackageNight(eventId: string, _requestedSlug?: string | null) {
  void _requestedSlug;
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [night, setNight] = useState<PackageNight | null>(null);
  const [ready, setReady] = useState(false);

  async function load(isCancelled?: () => boolean) {
    try {
      const [catalog, eventPayload, placePayload] = await Promise.all([
        fetch("/api/catalog", { cache: "no-store" }).then((response) => (response.ok ? response.json() : { products: [] })),
        fetch(`/api/events/${eventId}`, { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)),
        fetch("/api/places", { cache: "no-store" }).then((response) => (response.ok ? response.json() : { places: [] })),
      ]);
      if (isCancelled?.()) return;
      const catalogTyped = catalog as { products?: CatalogProduct[] };
      const eventPayloadTyped = eventPayload as { event?: Record<string, unknown> } | null;
      const placePayloadTyped = placePayload as { places?: PlaceHint[] };
      const event = eventPayloadTyped?.event;
        const venue = event ? String(event.venueName ?? "Miami") : "";
        const title = event
          ? customerListingTitle(String(event.name ?? "Experience"), event.performer ? String(event.performer) : null)
          : "";
        const adminCategory = event?.experienceCategory ? String(event.experienceCategory) : null;
        const slug =
          (isAgreedSlug(adminCategory) ? adminCategory : null) ||
          experienceSlugForNight({
            venue,
            title,
            category: event?.category ? String(event.category) : "",
            eventType: event?.eventType ? String(event.eventType) : "",
            placeCategory: event?.placeCategory ? String(event.placeCategory) : "",
            places: placePayloadTyped.places ?? [],
          });
        const storedCents =
          event?.experiencePriceCents == null ? null : Number(event.experiencePriceCents);
        const listingCents = resolveListingPriceCents({
          slug: isAgreedSlug(slug) ? slug : null,
          experiencePriceCents: hasStoredExperiencePrice(storedCents) ? storedCents : null,
          catalogPriceCents:
            (catalogTyped.products ?? []).find((row) => row.slug === slug)?.priceCents ?? null,
          explicitOverride: event?.explicitPrice === true,
        });
        const discovery = event?.discoveryStatus ? String(event.discoveryStatus) : "";
        const published = discovery === "discovery_ready" || discovery === "bookable";
        const sellable =
          nightAcceptsCheckout({
            reservationStatus: event?.reservationStatus ? String(event.reservationStatus) : null,
            bookable: event?.bookable === true,
            wingmanAvailable: event?.wingmanAvailable === true || event?.canBook === true,
            canBook: event?.canBook === true,
            bookingStatus: event?.bookingStatus ? String(event.bookingStatus) : null,
          }) && hasStoredExperiencePrice(listingCents);
        const eventMaxGuests = event?.maxGuests == null ? null : Number(event.maxGuests);
        const eventPriceType = isPriceType(event?.priceType) ? event.priceType : null;
        // Overlay listing price + price type onto the matched category product.
        setProducts(
          (sellable || (!published && hasStoredExperiencePrice(listingCents))) && isAgreedSlug(slug)
            ? (catalogTyped.products ?? [])
                .filter((row) => row.kind === "wingman_experience" && row.active && row.slug === slug)
                .map((row) => ({
                  ...row,
                  priceCents: listingCents as number,
                  priceType: resolveEventPriceType(eventPriceType, row.priceType) ?? row.priceType,
                  maxGuests: eventMaxGuests ?? row.maxGuests,
                }))
            : [],
        );
        if (event) {
          const catalogType =
            (catalogTyped.products ?? []).find((row) => row.slug === slug)?.priceType ?? null;
          setNight({
            title,
            venue,
            startsAt: event.startsAt ? String(event.startsAt) : null,
            experiencePriceCents: hasStoredExperiencePrice(listingCents) ? listingCents : null,
            experienceCurrency: String(event.experienceCurrency ?? "usd"),
            catalogSlug: isAgreedSlug(slug) ? slug : null,
            priceType: resolveEventPriceType(eventPriceType, catalogType),
          });
        } else {
          setNight(null);
        }
    } catch {
      // Keep the price already on screen if a refresh fails.
    } finally {
      if (!isCancelled?.()) setReady(true);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  useLiveCatalog(() => {
    void load();
  });

  return { products, night, ready };
}

export function dollars(cents: number) {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  });
}

/** Party size is always 1 (just you) or 2 (you + one guest). */
export function guestChoices(maxGuests: number | null) {
  const cap = Math.min(2, Math.max(1, maxGuests ?? 2));
  return Array.from({ length: cap }, (_, index) => {
    const value = index + 1;
    return { label: value === 1 ? "Just me" : "Me + 1 guest", value };
  });
}

/** Guest choices for a product: per-person totals scale, per-booking totals stay flat. */
export function guestFareChoices(product: { priceCents: number; slug: string; priceType?: "per_person" | "per_booking" | null }) {
  const perPerson = productChargesPerGuest(product);
  return [
    { label: `Just me · ${dollars(product.priceCents)}`, value: 1 },
    { label: `Me + 1 guest · ${dollars(perPerson ? product.priceCents * 2 : product.priceCents)}`, value: 2 },
  ];
}

/** Per-person fare choices with dollar totals for 1 vs 2 guests. */
export function perPersonGuestChoices(unitCents: number) {
  return [
    { label: `Just me · ${dollars(unitCents)}`, value: 1 },
    { label: `Me + 1 guest · ${dollars(unitCents * 2)}`, value: 2 },
  ];
}
