"use client";

import { CustomerNav, CUSTOMER_NAV_OFFSET } from "@/components/layout/CustomerNav";
import { BookingBlocker, PreviewNotice } from "@/components/preview/PreviewNotice";
import { PhotoFallback } from "@/components/ui/PhotoFallback";
import { experienceSlugForNight, nightAcceptsCheckout } from "@/lib/catalog/match-experience";
import { customerFareText, getsYouBody, getsYouLinkLabel } from "@/lib/catalog/customer-copy";
import { fixedPartySize, partySizeWords } from "@/lib/catalog/party-size";
import {
  hasStoredExperiencePrice,
  isAgreedSlug,
  isPriceType,
  productChargesPerGuest,
  type AgreedSlug,
  type PriceType,
} from "@/lib/catalog/pricing";
import type { CatalogProduct } from "@/lib/catalog/types";
import { detailAgeLine } from "@/lib/events/age-copy";
import { customerScheduleLabel } from "@/lib/events/customer-when";
import { customerListingTitle } from "@/lib/events/public-name";
import { customerListingImage } from "@/lib/photos/listing";
import { ArrowLeft, CalendarDays, Heart, MapPin, Share2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { rememberBookingOrigin } from "@/lib/experience/booking-origin";
import { trackProductEvent } from "@/lib/analytics/browser";
import { fetchFavouriteIds, toggleFavouriteEvent } from "@/lib/favorites/client";
import { venueIdFromLike } from "@/lib/favorites/ids";

type Experience = {
  title: string;
  subtitle: string;
  venue: string;
  image: string | null;
  photoLabel: string | null;
  reservationStatus: "NOT_RESERVABLE" | "REQUEST_ONLY" | "RESERVABLE";
  bookable: boolean;
  wingmanAvailable: boolean;
  canBook: boolean;
  bookingStatus: string | null;
  date: string;
  time: string;
  place: string;
  tags: string[];
  admission: string | null;
  wingmanAge: string | null;
  whenLabel: string;
  priceLine: string;
  getsYouLabel: string | null;
  getsYouBody: string;
  getsYouInclusions: string[];
  catalogSlug: AgreedSlug | "pool_party" | null;
  bookingsPaused: boolean;
  experiencePriceCents: number | null;
  priceType: PriceType | null;
  experienceCurrency: string;
  demoListing: boolean;
};

export default function ExperiencePage() {
  const router = useRouter();
  const params = useParams();
  const id = String(params.id ?? "");
  const [experience, setExperience] = useState<Experience | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [favorite, setFavorite] = useState(false);

  useEffect(() => {
    trackProductEvent("experience_viewed", { experienceId: id });
    void loadExperience(false);
    void fetchFavouriteIds()
      .then((result) => {
        if (result.ok) setFavorite(result.ids.includes(id));
      })
      .catch(() => undefined);
  }, [id]);

  async function loadExperience(background: boolean) {
    try {
      const [payload, catalogPayload] = await Promise.all([
        fetch(`/api/events/${id}`, { cache: "no-store" }).then(async (response) => {
          if (response.status === 404) return null;
          if (!response.ok) throw new Error("load");
          return response.json() as Promise<{ event?: Record<string, unknown> }>;
        }),
        fetch("/api/catalog", { cache: "no-store" }).then(async (response) => (response.ok ? response.json() : { products: [] })),
      ]);
      const event = payload?.event;
      if (!event) {
        setExperience(null);
        setError("This listing is no longer on Discover.");
        return;
      }
      {
        const products = (catalogPayload as { products?: CatalogProduct[] }).products ?? [];
        const venue = String(event.venueName ?? "");
        const photo = customerListingImage({
          venue,
          title: String(event.name ?? ""),
          eventImage: event.imageUrl ? String(event.imageUrl) : null,
          eventCredit: event.imageAttribution ? String(event.imageAttribution) : null,
          venuePhoto: event.venuePhoto ? String(event.venuePhoto) : null,
          venueId: event.venueId ? String(event.venueId) : null,
        });
        const reservationStatus =
          event.reservationStatus === "RESERVABLE" || event.reservationStatus === "REQUEST_ONLY"
            ? event.reservationStatus
            : "NOT_RESERVABLE";
        const eventName = String(event.name ?? "");
        const title = customerListingTitle(eventName, event.performer ? String(event.performer) : null);
        const adminCategory = event.experienceCategory ? String(event.experienceCategory) : null;
        const poolParty = adminCategory === "pool_party";
        const slug = poolParty
          ? "pool_party"
          : (isAgreedSlug(adminCategory) ? adminCategory : null) ??
            experienceSlugForNight({
              venue,
              title: eventName,
              category: event.category ? String(event.category) : "",
              eventType: event.eventType ? String(event.eventType) : "",
              placeCategory: event.placeCategory ? String(event.placeCategory) : "",
            });
        const agreed = isAgreedSlug(slug) ? slug : null;
        const catalogSlug = poolParty ? "pool_party" : agreed;
        const priceRaw = event.experiencePriceCents == null ? null : Number(event.experiencePriceCents);
        const priceType = isPriceType(event.priceType) ? event.priceType : null;
        const perPerson = productChargesPerGuest({ slug: agreed ?? "", priceType });
        const catalogCopy = products.find((product) => product.slug === agreed)?.includedCopy ?? null;
        const listingCopy = event.includedCopy ? String(event.includedCopy) : null;
        const explained = getsYouBody({ slug: agreed, catalogCopy, listingCopy });
        const visit = (event.visit ?? null) as { mode?: string; dateHeading?: string | null } | null;
        const openBooking = visit?.mode === "open" || id.startsWith("venue-");
        const time = displayTime(String(event.localTimeText ?? ""));
        const demoListing = /admin test|demo/i.test(title) || /admin test|demo/i.test(venue);
        setExperience({
          title,
          venue,
          subtitle: [poolParty ? "Pool Party" : String(event.category ?? "Night"), venue].filter(Boolean).join(" · "),
          image: photo?.src ?? null,
          photoLabel: photo?.label ?? null,
          reservationStatus,
          bookingStatus: event.bookingStatus ? String(event.bookingStatus) : null,
          date: String(event.localDate ?? ""),
          time,
          whenLabel: customerScheduleLabel({
            date: String(event.localDate ?? ""),
            time: String(event.localTimeText ?? time),
            openBooking,
            slug: agreed,
            dateHeading: visit?.dateHeading ?? null,
          }),
          place: String(event.neighborhood || event.area || "Miami"),
          bookable: event.bookable === true,
          wingmanAvailable: event.wingmanAvailable === true || event.canBook === true,
          canBook: event.canBook === true,
          tags: [event.musicGenre ? String(event.musicGenre) : "", String(event.category ?? "")].filter(Boolean),
          admission: null,
          wingmanAge: detailAgeLine({
            slug: agreed,
            venueContentStatus: event.venueContentStatus ? String(event.venueContentStatus) : null,
            venueAge: event.venueAgeRequirement ? String(event.venueAgeRequirement) : null,
          }),
          priceLine: customerFareText({ cents: priceRaw, slug: catalogSlug, priceType: poolParty ? "per_booking" : priceType }),
          getsYouLabel: getsYouLinkLabel({ cents: priceRaw, slug: catalogSlug, perPerson: poolParty ? false : perPerson }),
          getsYouBody: explained.body,
          getsYouInclusions: explained.inclusions,
          catalogSlug,
          bookingsPaused: String(event.bookingStatusNote ?? "").startsWith("BOOKINGS_PAUSED"),
          experiencePriceCents: hasStoredExperiencePrice(priceRaw) ? priceRaw : null,
          priceType,
          experienceCurrency: String(event.experienceCurrency ?? "usd"),
          demoListing,
        });
        setError("");
      }
    } catch {
      if (!background) setError("Something went wrong.");
    } finally {
      setLoaded(true);
    }
  }

  useLiveCatalog(() => {
    void loadExperience(true);
  });

  async function toggleFavorite() {
    const result = await toggleFavouriteEvent(id);
    if (!result.ok) {
      if (result.status === 401) {
        router.push(`/auth?next=${encodeURIComponent(`/experience/${id}`)}`);
      }
      return;
    }
    setFavorite(result.saved);
  }

  if (!loaded) {
    return (
      <main className="min-h-screen bg-[#09090D] text-white" aria-hidden>
        <div className="aspect-[4/3] animate-pulse bg-white/[0.06]" />
        <div className="mx-auto max-w-md px-4 pt-6">
          <div className="h-8 w-3/4 animate-pulse rounded bg-white/[0.06]" />
          <div className="mt-3 h-4 w-1/2 animate-pulse rounded bg-white/[0.04]" />
          <div className="mt-6 h-24 animate-pulse rounded-2xl bg-white/[0.04]" />
        </div>
      </main>
    );
  }
  if (!experience) {
    return (
      <main className="min-h-screen bg-[#09090D] px-4 py-16 text-white">
        <p className="text-sm text-white/70">{error || "Something went wrong."}</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-4 h-11 rounded-full bg-white px-5 text-sm font-semibold text-[#09090D]">
          Try Again
        </button>
        <a href="/discover" className="mt-3 inline-flex h-11 items-center text-sm text-white/70">Back to Discover</a>
      </main>
    );
  }

  const canCheckout =
    (experience.canBook ||
      nightAcceptsCheckout({
        reservationStatus: experience.reservationStatus,
        bookable: experience.bookable,
        wingmanAvailable: experience.wingmanAvailable,
        canBook: experience.canBook,
        bookingStatus: experience.bookingStatus,
      })) &&
    (isAgreedSlug(experience.catalogSlug) || experience.catalogSlug === "pool_party") &&
    hasStoredExperiencePrice(experience.experiencePriceCents) &&
    !experience.bookingsPaused;
  const fare =
    canCheckout && experience.catalogSlug && hasStoredExperiencePrice(experience.experiencePriceCents)
      ? {
          priceCents: experience.experiencePriceCents,
          perPerson: productChargesPerGuest({
            slug: experience.catalogSlug,
            priceType: experience.priceType,
          }),
          currency: experience.experienceCurrency,
        }
      : null;

  async function share() {
    const url = window.location.href;
    const title = experience?.title ?? "Wingman";
    if (navigator.share) {
      await navigator.share({ title, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(url).catch(() => undefined);
  }

  return (
    <main className="min-h-screen bg-[#09090D] pb-44 text-white">
      <section className="relative aspect-[4/3] w-full overflow-hidden bg-[#111115]">
        <PhotoFallback src={experience.image} alt={experience.title} hideLabel />
        {experience.photoLabel ? (
          <span className="absolute bottom-3 left-4 z-20 rounded-full bg-[#09090D]/80 px-2.5 py-1 text-[10px] font-semibold text-white">{experience.photoLabel}</span>
        ) : null}
        <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button type="button" onClick={() => router.push("/discover")} className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#09090D]" aria-label="Back">
            <ArrowLeft size={18} className="pointer-events-none" />
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={() => void share()} className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#09090D]" aria-label="Share">
              <Share2 size={17} className="pointer-events-none" />
            </button>
            <button
              type="button"
              onClick={() => void toggleFavorite()}
              className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#09090D]"
              aria-label={favorite ? (venueIdFromLike(id) ? "Remove saved venue" : "Remove saved event") : venueIdFromLike(id) ? "Save venue" : "Save event"}
              aria-pressed={favorite}
            >
              <Heart size={18} className={`pointer-events-none ${favorite ? "fill-[#FF1478] text-[#FF1478]" : "text-white"}`} />
            </button>
          </div>
        </div>
      </section>

      <PreviewNotice />
      <BookingBlocker className="mx-4 mt-3" />
      <section className="mx-auto max-w-md px-4 pt-5">
        <h1 className="break-words text-3xl font-semibold leading-tight">{experience.title}</h1>
        <p className="mt-2 break-words text-base text-white/80">{experience.venue}</p>
        {experience.demoListing ? (
          <p className="mt-2 text-xs leading-5 text-white/50">
            Demo listing for product testing. Not a venue partnership or guaranteed reservation.
          </p>
        ) : null}
        <div className="mt-4 space-y-3 text-sm leading-6 text-white/75">
          <div className="flex items-start gap-2">
            <CalendarDays size={15} className="mt-1 shrink-0 text-[#FF1478]" />
            <span className="break-words">{experience.whenLabel}</span>
          </div>
          <div className="flex items-start gap-2">
            <MapPin size={15} className="mt-1 shrink-0 text-[#FF1478]" />
            <span className="break-words">{experience.place}</span>
          </div>
        </div>
        {experience.wingmanAge ? <p className="mt-4 break-words text-sm font-medium leading-6 text-white">{experience.wingmanAge}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {experience.tags.map((tag) => (
            <span key={tag} className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] leading-5 text-white/65">
              {tag}
            </span>
          ))}
        </div>

        {experience.catalogSlug === "nightclub" && experience.getsYouBody ? (
          <div className="mt-8 border-t border-white/10 pt-6">
            <p className="text-sm font-semibold">About</p>
            <p className="mt-3 break-words text-sm leading-6 text-white/70">{experience.getsYouBody}</p>
          </div>
        ) : null}
        {canCheckout && fare ? (
          <div className="mt-8 border-t border-white/10 pt-6">
            <p className="text-sm font-semibold">{experience.priceLine}</p>
            {fixedPartySize(experience.catalogSlug) != null ? (
              <p className="mt-2 text-sm text-white/80">
                Party size · {partySizeWords(fixedPartySize(experience.catalogSlug) as number)}
              </p>
            ) : null}
            {experience.getsYouLabel ? (
              <>
                <a href="#what-your-price-gets-you" className="mt-2 inline-block text-sm font-semibold text-[#FF6FA6] underline">
                  {experience.getsYouLabel}
                </a>
                <div id="what-your-price-gets-you" className="mt-3">
                  {experience.getsYouBody ? <p className="break-words text-sm leading-6 text-white/75">{experience.getsYouBody}</p> : null}
                  {experience.getsYouInclusions.length > 0 ? (
                    <ul className="mt-3 space-y-1 text-sm leading-6 text-white/75">
                      {experience.getsYouInclusions.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm leading-6 text-white/55">
                Fixed Wingman experience price for this listing only. This is not concert or venue admission.
                Extras at the venue are separate.
              </p>
            )}
          </div>
        ) : (
          <div className="mt-8 border-t border-white/10 pt-6">
            <p className="text-sm font-semibold">
              {experience.bookingsPaused
                ? "New bookings are paused for this event."
                : isAgreedSlug(experience.catalogSlug) &&
              nightAcceptsCheckout({
                reservationStatus: experience.reservationStatus,
                bookable: experience.bookable,
                wingmanAvailable: experience.wingmanAvailable,
                bookingStatus: experience.bookingStatus,
              }) &&
              !hasStoredExperiencePrice(experience.experiencePriceCents)
                ? "Price not set for this experience."
                : "Wingman experiences are not available yet."}
            </p>
            <p className="mt-2 text-sm leading-6 text-white/55">
              {experience.bookingsPaused
                ? "This listing stays visible. New bookings stay closed until it is resumed."
                : isAgreedSlug(experience.catalogSlug) &&
              !hasStoredExperiencePrice(experience.experiencePriceCents)
                ? "Checkout stays hidden until an admin sets this listing’s fixed price."
                : "This night is listed for discovery. It is not a bookable offer."}
            </p>
            <div className="mt-4">
              <button type="button" onClick={() => router.push("/discover")} className="flex h-12 w-full items-center justify-center rounded-2xl border border-white/15 text-sm font-semibold">
                Back to Discover
              </button>
            </div>
          </div>
        )}
      </section>

      {canCheckout && experience.catalogSlug ? (
        <div className="fixed inset-x-0 z-30 border-t border-white/10 bg-[#09090D]/95 px-4 py-3 backdrop-blur-xl" style={{ bottom: CUSTOMER_NAV_OFFSET }}>
          <div className="mx-auto max-w-md">
            <p className="mb-2 text-center text-xs leading-5 text-white/55">A Wingman is assigned after payment. You do not choose the host.</p>
            <button
              type="button"
              onClick={() => {
                rememberBookingOrigin(id, `/experience/${id}`);
                router.push(`/experience/${id}/when?slug=${experience.catalogSlug}`);
              }}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] px-5 text-sm font-semibold text-white"
            >
              Book now
            </button>
          </div>
        </div>
      ) : null}
      <CustomerNav />
    </main>
  );
}

function displayTime(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed || /check source/i.test(trimmed)) return "";
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return trimmed;
  const hour = Number(match[1]);
  const mer = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${match[2]} ${mer}`;
}
