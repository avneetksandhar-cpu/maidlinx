"use client";

import { CustomerDateTime, type DateTimeModel } from "@/features/events/CustomerDateTime";
import { schedulePriceLine, type ScheduleSlotView } from "@/lib/events/availability";
import { mapEmbedSrc } from "@/lib/booking-flow/locations";
import { bookingOrigin } from "@/lib/experience/booking-origin";
import { fixedPartySize } from "@/lib/catalog/party-size";
import { presentListingPrice } from "@/lib/catalog/pricing";
import { venueIdFromLike } from "@/lib/favorites/ids";
import { customerListingImage } from "@/lib/photos/listing";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

export default function ChooseWhenPage() {
  return (
    <Suspense fallback={<main className="min-h-dvh bg-[#07060f]" />}>
      <ChooseWhen />
    </Suspense>
  );
}

function ChooseWhen() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const eventId = String(params.id ?? "");
  const requestedStart = searchParams.get("startsAt");
  const [model, setModel] = useState<DateTimeModel | null>(null);
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");

  function loadWhen(cancelled?: () => boolean) {
    void fetch(`/api/events/${eventId}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("This experience is not available.");
        return response.json() as Promise<{ event?: Record<string, unknown> }>;
      })
      .then((payload) => {
        if (cancelled?.()) return;
        const event = payload.event;
        if (!event) throw new Error("This experience is not available.");
        const venue = String(event.venueName ?? "Miami");
        const title = String(event.name ?? "Experience");
        const photo = coverForBooking(eventId, event, venue, title);
        if (String(event.bookingStatusNote ?? "").startsWith("BOOKINGS_PAUSED")) {
          throw new Error("New bookings are paused for this event.");
        }
        const category = String(event.experienceCategory ?? event.catalogSlug ?? "");
        const priceType = event.priceType === "per_person" || event.priceType === "per_booking" ? event.priceType : null;
        const rawCents = event.experiencePriceCents == null ? null : Number(event.experiencePriceCents);
        const presented = presentListingPrice({
          slug: category,
          experiencePriceCents: Number.isFinite(rawCents) ? rawCents : null,
          priceType,
          maxGuests: event.maxGuests == null ? 2 : Number(event.maxGuests),
        });
        const cents = presented.cents;
        const schedule = (event.schedule ?? {}) as {
          configured?: boolean;
          bookingEnabled?: boolean;
          slots?: ScheduleSlotView[];
        };
        const visit = (event.visit ?? null) as {
          mode?: "official" | "open" | "availability";
          dateHeading?: string;
          timeHeading?: string;
          notice?: string | null;
          eventLine?: string | null;
          venueHoursLine?: string | null;
          attribution?: string | null;
          closedDates?: string[];
          allowCustomTime?: boolean;
          slots?: Array<{ id: string; startsAt: string }>;
        } | null;
        const visitSlots = Array.isArray(visit?.slots) ? visit.slots : [];
        const slots = Array.isArray(schedule.slots) ? schedule.slots : [];
        setSlug(category);
        const categoryLine =
          category === "dinner" ? "Dinner experience" : category === "yacht" ? "Yacht experience" : category === "nightclub" ? "Nightclub experience" : category === "pool_party" ? "Pool Party" : "Experience";
        setModel({
          title,
          venue,
          place: String(event.neighborhood || event.area || venue),
          photo,
          categoryLine,
          priceLine: schedulePriceLine({
            cents: Number.isFinite(cents) ? cents : null,
            perPerson: presented.perPerson,
            maxGuests: presented.maxGuests,
            partySize: fixedPartySize(category),
          }),
          bookingEnabled: visit?.mode === "availability" ? visitSlots.length > 0 : true,
          configured: visit?.mode === "availability",
          slots,
          mode: visit?.mode ?? "open",
          dateHeading: visit?.dateHeading,
          timeHeading: visit?.timeHeading,
          notice: visit?.notice,
          eventLine: visit?.eventLine,
          venueHoursLine: visit?.venueHoursLine,
          attribution: visit?.attribution,
          closedDates: visit?.closedDates ?? [],
          allowCustomTime: Boolean(visit?.allowCustomTime),
          preselectStartsAt: visit?.mode === "official" && visitSlots.length === 1 ? visitSlots[0]?.startsAt ?? null : null,
          mapSrc: streetMapSrc(event.latitude, event.longitude),
        });
      })
      .catch((reason) => {
        if (!cancelled?.() && !model) setError(reason instanceof Error ? reason.message : "This experience is not available.");
      });
  }

  useEffect(() => {
    let cancelled = false;
    loadWhen(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  useLiveCatalog(() => {
    loadWhen();
  });

  if (error) {
    return (
      <main className="min-h-dvh bg-[#07060f] px-5 py-16 text-white">
        <p className="text-sm text-white/70">{error}</p>
        <button type="button" onClick={() => router.push("/discover")} className="mt-4 text-sm text-white/80">
          Back to Discover
        </button>
      </main>
    );
  }
  if (!model) return <main className="min-h-dvh bg-[#07060f]" />;

  return (
    <main>
      <CustomerDateTime
        model={model}
        initialStartsAt={requestedStart}
        onBack={() => router.push(bookingOrigin(eventId))}
        onContinue={(slot) => {
          const query = new URLSearchParams();
          if (slug) query.set("slug", slug);
          query.set("startsAt", slot.startsAt);
          query.set("timezone", "America/New_York");
          const occurrence = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(slot.id)
            ? slot.id
            : eventId;
          router.push(`/experience/${occurrence}/package/guests?${query.toString()}`);
        }}
      />
    </main>
  );
}

function streetMapSrc(latitude: unknown, longitude: unknown): string | null {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < 25.4 || lat > 26.2 || lng < -80.6 || lng > -79.9) return null;
  return mapEmbedSrc({ label: "Listing", neighborhood: "Miami", lat, lng, source: "preset" });
}

function textField(value: unknown): string | null {
  const clean = String(value ?? "").trim();
  return clean || null;
}

/** Same file the Discover card and the detail hero use for this listing. */
function coverForBooking(eventId: string, event: Record<string, unknown>, venue: string, title: string): string | null {
  const openVenueId = venueIdFromLike(eventId);
  return (
    customerListingImage({
      venue,
      title,
      eventImage: textField(event.imageUrl),
      eventCredit: textField(event.imageAttribution),
      venuePhoto: textField(event.venuePhoto) ?? textField(event.imageUrl),
      venueId: textField(event.venueId) ?? openVenueId,
    })?.src ?? null
  );
}
