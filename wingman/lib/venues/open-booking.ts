import { experienceSlugForNight } from "@/lib/catalog/match-experience";
import {
  experienceLineCharge,
  hasStoredExperiencePrice,
  isAgreedSlug,
  normalizeStripeCurrency,
  resolveListingPriceCents,
  type AgreedSlug,
} from "@/lib/catalog/pricing";
import { experienceLabel } from "@/lib/catalog/rules";
import { getCatalogBySlug } from "@/lib/catalog/service";
import type { CartItemInput, PricedCartItem } from "@/lib/catalog/types";
import { VENUE_DEACTIVATED_MESSAGE, venueAcceptsBookings } from "@/lib/bookings/guard";
import { mapPublicEvent, type PublicEvent } from "@/lib/marketplace/queries";
import { getSql } from "@/lib/neon";
import { assertServerPrice } from "@/lib/payments/checkout-guard";
import { listingPhoto } from "@/lib/photos/listing";
import { resolveEventPriceType } from "@/lib/events/phase2";
import { resolveVenueSlot } from "@/lib/venues/booking-slot";

const VENUE_PREFIX = "venue-";
const UUID = /^[0-9-a-f]{8}-[0-9-a-f]{4}-[0-9-a-f]{4}-[0-9-a-f]{4}-[0-9-a-f]{12}$/i;

export function venueBookingId(venueId: string): string {
  return `${VENUE_PREFIX}${venueId}`;
}

export function venueIdFromBooking(eventId: string | null | undefined): string | null {
  if (!eventId?.startsWith(VENUE_PREFIX)) return null;
  const id = eventId.slice(VENUE_PREFIX.length);
  return UUID.test(id) ? id : null;
}

type OpenVenue = {
  id: string;
  name: string;
  category: string;
  neighborhood: string;
  photo: string | null;
  hours: unknown;
  directoryActive: boolean;
  notArchived: boolean;
  contentStatus: string;
  ageRequirement: string | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
};

function text(value: unknown): string | null {
  const clean = String(value ?? "").trim();
  return clean || null;
}

async function loadOpenVenue(venueId: string): Promise<OpenVenue | null> {
  if (!UUID.test(venueId)) return null;
  const rows = (await getSql()`
    SELECT id, name, place_category, neighborhood, hero_photo_url, operating_hours,
           latitude, longitude, address,
           COALESCE(image_review_required, false) AS image_review_required,
           directory_active, (archived_at IS NULL) AS not_archived,
           content_status, age_requirement
    FROM venues
    WHERE id = ${venueId}::uuid
    LIMIT 1
  `) as Array<Record<string, unknown>>;
  const row = rows[0];
  if (!row) return null;
  const name = String(row.name ?? "");
  const storedHero = row.image_review_required ? null : text(row.hero_photo_url);
  const photo = listingPhoto({
    id: String(row.id),
    venue: name,
    eventImage: storedHero,
    venuePhoto: storedHero,
  }).src;
  return {
    id: String(row.id),
    name,
    category: String(row.place_category ?? ""),
    neighborhood: text(row.neighborhood) ?? "Miami",
    photo: photo || null,
    hours: row.operating_hours ?? null,
    directoryActive: row.directory_active !== false,
    notArchived: row.not_archived !== false,
    contentStatus: String(row.content_status ?? ""),
    ageRequirement: text(row.age_requirement),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    address: text(row.address),
  };
}

function slugForVenue(venue: OpenVenue): AgreedSlug | null {
  const slug = experienceSlugForNight({
    venue: venue.name,
    title: venue.name,
    placeCategory: venue.category,
    category: venue.category,
  });
  return isAgreedSlug(slug) ? slug : null;
}

/** Booking screen payload for a venue that has no event. Same shape as a public event. */
export async function venueBookingEvent(venueId: string): Promise<(PublicEvent & {
  latitude: number | null;
  longitude: number | null;
  address: string | null;
}) | null> {
  const venue = await loadOpenVenue(venueId);
  if (!venue || !venueAcceptsBookings(venue.directoryActive, venue.notArchived)) return null;
  const slug = slugForVenue(venue);
  if (!slug) return null;
  const product = await getCatalogBySlug(slug);
  const listingCents = resolveListingPriceCents({
    slug,
    experiencePriceCents: null,
    catalogPriceCents: product?.priceCents ?? null,
  });
  if (!hasStoredExperiencePrice(listingCents)) return null;
  const slot = resolveVenueSlot(slug, venue.hours);
  const photo = venue.photo;
  const mapped = mapPublicEvent(
    {
      id: venueBookingId(venue.id),
      external_id: venueBookingId(venue.id),
      name: venue.name,
      venue_name: venue.name,
      area: venue.neighborhood,
      neighborhood: venue.neighborhood,
      category: slug,
      place_category: venue.category,
      experience_category: slug,
      experience_price_cents: listingCents,
      price_type: product?.priceType ?? null,
      experience_currency: "usd",
      age_requirement: slug === "dinner" ? (venue.contentStatus === "VERIFIED" ? venue.ageRequirement ?? "" : "") : "21+",
      venue_content_status: venue.contentStatus,
      venue_age_requirement: venue.ageRequirement,
      local_date: slot.date,
      local_time_text: slot.timeText,
      starts_at: slot.startsAt,
      timezone: "America/New_York",
      official_source_url: "",
      discovery_status: "bookable",
      import_status: "approved",
      booking_status: "DISCOVERY_ONLY",
      reservation_status: "RESERVABLE",
      image_url: photo,
      image_usage_verified: Boolean(photo),
      image_review_required: false,
      image_attribution: photo ? "Venue photo" : null,
      venue_photo_url: photo,
      venue_id: venue.id,
      latitude: venue.latitude,
      longitude: venue.longitude,
      address: venue.address,
    },
    false,
    product ? { [slug]: product.priceCents } : {},
  );
  return { ...mapped, latitude: venue.latitude, longitude: venue.longitude, address: venue.address };
}

/** Price a zero-event venue through the catalog fare. Does not touch a stored event. */
export async function priceVenueBooking(item: CartItemInput, productSlug: string): Promise<PricedCartItem> {
  const venueId = venueIdFromBooking(item.eventId);
  if (!venueId) throw new Error("That night is no longer listed.");
  const venue = await loadOpenVenue(venueId);
  if (!venue) throw new Error("That night is no longer listed.");
  if (!venueAcceptsBookings(venue.directoryActive, venue.notArchived)) {
    throw new Error(VENUE_DEACTIVATED_MESSAGE);
  }
  const slug = slugForVenue(venue);
  if (!slug || slug !== productSlug) {
    throw new Error("That experience does not match this night’s category.");
  }
  const product = await getCatalogBySlug(slug);
  if (!product || !product.active) throw new Error("That experience is not available.");
  const listingCents = resolveListingPriceCents({
    slug,
    experiencePriceCents: null,
    catalogPriceCents: product.priceCents,
  });
  if (!hasStoredExperiencePrice(listingCents)) {
    throw new Error("Checkout is hidden until an admin sets a real price for this experience.");
  }
  const requested = item.startsAt ? new Date(item.startsAt) : null;
  const chosenStart =
    requested && !Number.isNaN(requested.getTime()) && requested.getTime() > Date.now() ? requested.toISOString() : null;
  const slot = resolveVenueSlot(slug, venue.hours);
  const charge = experienceLineCharge(
    {
      slug: product.slug,
      priceCents: listingCents,
      priceType: resolveEventPriceType(product.priceType, product.priceType),
    },
    item.guestCount,
  );
  assertServerPrice({
    quoteTotalCents: charge.lineCents,
    clientAmountCents: item.clientAmountCents ?? null,
  });
  return {
    ...item,
    startsAt: chosenStart ?? slot.startsAt,
    venueName: venue.name,
    catalogId: product.id,
    unitPriceCents: charge.lineCents,
    currency: normalizeStripeCurrency("usd"),
    experienceName: product.name,
    label: experienceLabel(product, item),
  };
}
