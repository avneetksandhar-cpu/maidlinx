import {
  canStartWingmanCheckout,
  customerAvailability,
  type CustomerAvailability,
} from "@/lib/catalog/availability";
import { experienceSlugForNight } from "@/lib/catalog/match-experience";
import {
  hasStoredExperiencePrice,
  isPriceType,
  priceTypeForSlug,
  resolveListingPriceCents,
  type PriceType,
} from "@/lib/catalog/pricing";
import { resolveEventPriceType } from "@/lib/events/phase2";
import { publicSourceLabel } from "@/lib/events/normalize";
import { publicListingName } from "@/lib/events/public-name";
import { toIsoDate } from "@/lib/events/timezone";

export type PublicEvent = {
  id: string;
  externalId: string;
  name: string;
  performer: string | null;
  venueName: string;
  area: string;
  neighborhood: string;
  category: string;
  musicGenre: string | null;
  eventType: string | null;
  atmosphere: string | null;
  dressCode: string | null;
  estimatedSpendText: string | null;
  priceText: string | null;
  /** Admin-stored Wingman experience price (cents). Null = checkout blocked. */
  experiencePriceCents: number | null;
  /** Listing price type when set; else catalog/slug seed (dinner = per_booking). */
  priceType: PriceType | null;
  experienceCurrency: string;
  experienceCategory: string | null;
  ageRequirement: string;
  localDate: string;
  localTimeText: string;
  startsAt: string | null;
  timezone: string;
  officialSourceUrl: string;
  sourceLabel: string;
  lastVerified: string | null;
  lastUpdated: string | null;
  discoveryStatus: string;
  bookingStatus: string;
  reservationStatus: "NOT_RESERVABLE" | "REQUEST_ONLY" | "RESERVABLE";
  importStatus: string;
  placeCategory: string | null;
  availableServices: string[];
  /** VIP table offer path (wingman_event_offers). */
  bookable: boolean;
  /** Wingman experience Book Now path (priced published listing). */
  wingmanAvailable: boolean;
  canBook: boolean;
  customerStatus: CustomerAvailability;
  /** Discover list lane — published Neon catalog nights are "discovery". */
  listingLane: "discovery" | "bookable";
  bookingStatusNote: string;
  imageUsageVerified: boolean;
  imageUrl: string | null;
  imageAttribution: string | null;
  venuePhoto: string | null;
  venueId: string | null;
  /** Listing inclusion copy. Null when the row has none. */
  includedCopy?: string | null;
  /** Venue directory content status. Dinner age is shown only when this is VERIFIED. */
  venueContentStatus?: string | null;
  /** Venue attendance policy. Not a substitute for an unverified dinner. */
  venueAgeRequirement?: string | null;
};

export type PublicOffer = {
  id: string;
  serviceType: string;
  tablePackageName: string | null;
  maxGroupSize: number | null;
  minimumSpendCents: number | null;
  serviceFeeCents: number;
  taxesAndFeesCents: number;
  arrivalWindow: string | null;
  dressRequirement: string | null;
  ageRequirement: string | null;
  cancellationTerms: string;
  terms: string;
  expiresAt: string;
  wingman: {
    id: string;
    displayName: string;
    photoUrl: string | null;
    areas: string[];
    specialties: string[];
  };
};

function customerBookingNote(value: unknown): string {
  const note = String(value ?? "");
  if (note.startsWith("BOOKINGS_PAUSED")) return "BOOKINGS_PAUSED";
  return note;
}

function reservationOf(row: Record<string, unknown>): PublicEvent["reservationStatus"] {
  const value = String(row.reservation_status ?? "NOT_RESERVABLE");
  if (value === "RESERVABLE" || value === "REQUEST_ONLY") return value;
  return "NOT_RESERVABLE";
}

function isoStamp(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Map a Neon public event row for Discover / experience.
 * `bookable` = VIP offer inventory. `wingmanAvailable`/`canBook` = Wingman experience checkout.
 */
export function mapPublicEvent(
  row: Record<string, unknown>,
  bookable: boolean,
  /** slug -> admin catalog price (cents); wins over code seeds when the listing has no override. */
  catalogPrices: Record<string, number> = {},
): PublicEvent {
  const venueName = String(row.venue_name ?? row.venueName ?? "");
  const name = String(row.name);
  const placeCategory = row.place_category ? String(row.place_category) : null;
  const experienceCategory = row.experience_category ? String(row.experience_category) : null;
  const storedCents =
    row.experience_price_cents == null ? null : Number(row.experience_price_cents);
  const poolParty = experienceCategory === "pool_party";
  const slugHint = {
    venue: venueName,
    title: name,
    category: poolParty ? "pool_party" : experienceCategory || String(row.category ?? ""),
    eventType: row.event_type ? String(row.event_type) : null,
    placeCategory: poolParty ? null : placeCategory,
  };
  const slug = poolParty ? null : experienceSlugForNight(slugHint);
  const experiencePriceCents = poolParty
    ? hasStoredExperiencePrice(storedCents)
      ? storedCents
      : null
    : resolveListingPriceCents({
        slug,
        experiencePriceCents: hasStoredExperiencePrice(storedCents) ? storedCents : null,
        catalogPriceCents: slug ? (catalogPrices[slug] ?? null) : null,
      });
  const catalogPriceType = poolParty ? "per_booking" : slug ? priceTypeForSlug(slug) : null;
  const priceType = resolveEventPriceType(
    isPriceType(row.price_type) ? row.price_type : null,
    catalogPriceType,
  );
  const availabilityInput = {
    discoveryStatus: String(row.discovery_status ?? ""),
    importStatus: String(row.import_status ?? "approved"),
    bookingStatus: String(row.booking_status ?? "DISCOVERY_ONLY"),
    reservationStatus: reservationOf(row),
    stale: Boolean(row.stale),
    merged: Boolean(row.merged_into_id),
    startsAt: isoStamp(row.starts_at),
    experiencePriceCents,
    ...slugHint,
  };
  const customerStatus = customerAvailability(availabilityInput);
  const canBook = canStartWingmanCheckout(availabilityInput);
  const discovery = String(row.discovery_status ?? "");
  const listingLane: PublicEvent["listingLane"] =
    bookable || discovery === "bookable" ? "bookable" : "discovery";

  return {
    id: String(row.id),
    externalId: String(row.external_id),
    name: publicListingName(name),
    performer: row.performer ? String(row.performer) : null,
    venueName,
    area: String(row.area),
    neighborhood: String(row.neighborhood ?? row.area ?? ""),
    category: String(row.category),
    musicGenre: row.music_genre ? String(row.music_genre) : null,
    eventType: row.event_type ? String(row.event_type) : null,
    atmosphere: row.atmosphere ? String(row.atmosphere) : null,
    dressCode: row.dress_code ? String(row.dress_code) : null,
    estimatedSpendText: row.estimated_spend_text
      ? String(row.estimated_spend_text)
      : row.price_text
        ? String(row.price_text)
        : null,
    priceText: row.price_text ? String(row.price_text) : null,
    experiencePriceCents,
    priceType,
    experienceCurrency: row.experience_currency ? String(row.experience_currency) : "usd",
    experienceCategory: experienceCategory ?? (slug ?? null),
    ageRequirement: String(row.age_requirement),
    localDate: toIsoDate(row.local_date),
    localTimeText: String(row.local_time_text),
    startsAt: isoStamp(row.starts_at),
    timezone: String(row.timezone ?? "America/New_York"),
    officialSourceUrl: String(row.official_source_url),
    sourceLabel: publicSourceLabel(row.source_slug ? String(row.source_slug) : null),
    lastVerified: row.source_verified_at ? String(row.source_verified_at) : null,
    lastUpdated: row.last_synced_at
      ? String(row.last_synced_at)
      : row.updated_at
        ? String(row.updated_at)
        : null,
    discoveryStatus: discovery,
    bookingStatus: String(row.booking_status ?? "DISCOVERY_ONLY"),
    reservationStatus: reservationOf(row),
    importStatus: String(row.import_status ?? "approved"),
    placeCategory,
    availableServices: Array.isArray(row.available_services) ? (row.available_services as string[]) : [],
    bookable,
    wingmanAvailable: canBook,
    canBook,
    customerStatus,
    listingLane,
    bookingStatusNote: customerBookingNote(row.booking_status_note),
    imageUsageVerified:
      Boolean(row.image_usage_verified) && !Boolean(row.image_review_required),
    imageUrl:
      Boolean(row.image_usage_verified) &&
      !Boolean(row.image_review_required) &&
      row.image_url
        ? String(row.image_url)
        : null,
    imageAttribution:
      Boolean(row.image_usage_verified) &&
      !Boolean(row.image_review_required) &&
      row.image_attribution
        ? String(row.image_attribution)
        : null,
    // Only approved heroes (SQL already gates IMAGE_REVIEW_REQUIRED + banned files).
    venuePhoto: row.venue_photo_url ? String(row.venue_photo_url) : null,
    venueId: row.venue_id ? String(row.venue_id) : null,
    includedCopy: row.included_copy ? String(row.included_copy) : null,
    venueContentStatus: row.venue_content_status ? String(row.venue_content_status) : null,
    venueAgeRequirement: row.venue_age_requirement ? String(row.venue_age_requirement) : null,
  };
}
