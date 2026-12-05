import { customerFareText } from "@/lib/catalog/customer-copy";
import {
  dollarsFromCents,
  hasStoredExperiencePrice,
  resolveListingPriceCents,
} from "@/lib/catalog/pricing";
import { experienceSlugForNight, type PlaceHint } from "@/lib/catalog/match-experience";

/** Customer-facing status. Only stored confirmation, time, and inventory can set these. */
export const CUSTOMER_AVAILABILITY = ["Available", "Sold Out", "Unavailable", "Availability Not Confirmed"] as const;
export type CustomerAvailability = (typeof CUSTOMER_AVAILABILITY)[number];

export type AvailabilityInput = {
  discoveryStatus?: string | null;
  importStatus?: string | null;
  bookingStatus?: string | null;
  reservationStatus?: string | null;
  stale?: boolean;
  merged?: boolean;
  startsAt?: Date | string | null;
  /** Stop new bookings at this time. Null falls back to startsAt. */
  bookingCutoffAt?: Date | string | null;
  now?: Date;
  spotsRemaining?: number | null;
  /** Per-event capacity (any category). When set, spotsRemaining === 0 means Sold Out. */
  capacity?: number | null;
  /** Admin-stored listing price. Required for discovery-import paid checkout. */
  experiencePriceCents?: number | null;
  venue?: string | null;
  title?: string | null;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
  places?: PlaceHint[];
};

export type AlternativeListing = {
  id: string;
  name?: string | null;
  venueName?: string | null;
  localDate?: string | null;
  localTimeText?: string | null;
  startsAt?: string | null;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
  neighborhood?: string | null;
  area?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  priceText?: string | null;
  priceMinCents?: number | null;
  customerStatus?: string | null;
};

export type RankedAlternative = {
  id: string;
  href: string;
  name: string;
  venueName: string;
  whenLabel: string;
  reason: string;
};

function parseStart(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const start = value instanceof Date ? value : new Date(value);
  return Number.isNaN(start.getTime()) ? null : start;
}

function confirmedByOperator(input: AvailabilityInput): boolean {
  return (
    String(input.bookingStatus ?? "") === "VERIFIED_AVAILABLE" ||
    input.reservationStatus === "RESERVABLE" ||
    String(input.discoveryStatus ?? "") === "bookable"
  );
}

/** Match public Discover window: night stays bookable until 6h after start when no explicit cutoff. */
const LISTING_BOOKING_GRACE_MS = 6 * 60 * 60 * 1000;

function inventoryClosed(input: AvailabilityInput): CustomerAvailability | null {
  if (input.stale || input.merged) return "Unavailable";
  const booking = String(input.bookingStatus ?? "");
  const discovery = String(input.discoveryStatus ?? "");
  const imported = String(input.importStatus ?? "approved");
  if (booking === "CANCELLED" || discovery === "cancelled" || discovery === "expired") return "Unavailable";
  if (imported === "rejected") return "Unavailable";
  const start = parseStart(input.startsAt);
  const now = input.now ?? new Date();
  const explicitCutoff = parseStart(input.bookingCutoffAt);
  if (explicitCutoff) {
    if (now.getTime() >= explicitCutoff.getTime()) return "Unavailable";
  } else if (start && now.getTime() >= start.getTime() + LISTING_BOOKING_GRACE_MS) {
    return "Unavailable";
  }
  const slug = experienceSlugForNight(input);
  const capacitySet = typeof input.capacity === "number" && input.capacity >= 1;
  if ((slug === "nightclub" || capacitySet) && input.spotsRemaining === 0) return "Sold Out";
  return null;
}

/**
 * Published Neon catalog night with an admin-stored Wingman price.
 * Opens Book Now → Stripe without inventing a venue partnership claim.
 * Sold out / cancelled / past / yacht off-window stay closed.
 */
export function discoveryImportIsPaidOffer(input: AvailabilityInput): boolean {
  if (inventoryClosed(input)) return false;
  const discovery = String(input.discoveryStatus ?? "");
  const imported = String(input.importStatus ?? "approved");
  if (imported !== "approved") return false;
  if (discovery !== "discovery_ready" && discovery !== "bookable") return false;
  const start = parseStart(input.startsAt);
  if (!start) return false;
  if (String(input.category ?? "").trim().toLowerCase() === "pool_party") {
    return hasStoredExperiencePrice(input.experiencePriceCents);
  }
  const slug = experienceSlugForNight(input);
  if (!slug) return false;
  return resolveListingPriceCents({ slug, experiencePriceCents: input.experiencePriceCents }) != null;
}

/**
 * Honest status from stored fields.
 * Sold out, cancelled, and past nights stay closed.
 * Priced published catalog nights are Available for Wingman checkout.
 */
export function customerAvailability(input: AvailabilityInput): CustomerAvailability {
  const closed = inventoryClosed(input);
  if (closed) return closed;
  const discovery = String(input.discoveryStatus ?? "");
  const imported = String(input.importStatus ?? "approved");
  if (imported !== "approved") return "Availability Not Confirmed";
  if (discovery !== "discovery_ready" && discovery !== "bookable") return "Availability Not Confirmed";
  const start = parseStart(input.startsAt);
  if (!start) return "Availability Not Confirmed";
  if (confirmedByOperator(input) || discoveryImportIsPaidOffer(input)) return "Available";
  // Published night without a stored price stays listed but not checkout-ready.
  if (experienceSlugForNight(input)) return "Availability Not Confirmed";
  return "Availability Not Confirmed";
}

export function readListingAvailability(
  row: Record<string, unknown>,
  spotsRemaining?: number | null,
): { customerStatus: CustomerAvailability; canBook: boolean } {
  const listing = {
    venue: row.venue_name ? String(row.venue_name) : "",
    title: row.name ? String(row.name) : "",
    category: row.category ? String(row.category) : "",
    eventType: row.event_type ? String(row.event_type) : "",
    placeCategory: row.place_category ? String(row.place_category) : null,
  };
  const slug = experienceSlugForNight(listing);
  const input: AvailabilityInput = {
    discoveryStatus: String(row.discovery_status ?? ""),
    importStatus: String(row.import_status ?? "approved"),
    bookingStatus: String(row.booking_status ?? ""),
    reservationStatus: row.reservation_status ? String(row.reservation_status) : null,
    stale: Boolean(row.stale),
    merged: Boolean(row.merged_into_id),
    startsAt: row.starts_at ? String(row.starts_at) : null,
    bookingCutoffAt: row.booking_cutoff_at ? String(row.booking_cutoff_at) : null,
    capacity: row.capacity == null ? null : Number(row.capacity),
    experiencePriceCents:
      row.experience_price_cents == null ? null : Number(row.experience_price_cents),
    spotsRemaining: slug === "nightclub" || row.capacity != null ? spotsRemaining : undefined,
    ...listing,
  };
  return {
    customerStatus: customerAvailability(input),
    canBook: canStartWingmanCheckout(input),
  };
}

/**
 * Checkout for Available inventory with an agreed experience slug and stored price.
 * Operator-confirmed OR priced published discovery imports. Never invents a fare.
 */
export function canStartWingmanCheckout(input: AvailabilityInput): boolean {
  if (customerAvailability(input) !== "Available") return false;
  if (String(input.category ?? "").trim().toLowerCase() === "pool_party") {
    return hasStoredExperiencePrice(input.experiencePriceCents);
  }
  if (experienceSlugForNight(input) == null) return false;
  // Operator RESERVABLE / VERIFIED can open once price exists; discovery imports require price via discoveryImportIsPaidOffer.
  const slug = experienceSlugForNight(input);
  const price = resolveListingPriceCents({ slug, experiencePriceCents: input.experiencePriceCents });
  if (price == null) return false;
  if (discoveryImportIsPaidOffer(input)) return true;
  return confirmedByOperator(input);
}

/** Same category bucket. Lounge and other events stay themselves and do not inherit a fare. */
export function listingCategoryKey(input: {
  venue?: string | null;
  title?: string | null;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
  places?: PlaceHint[];
}): string | null {
  const slug = experienceSlugForNight(input);
  if (slug) return slug;
  const raw = String(input.placeCategory || input.category || input.eventType || "")
    .trim()
    .toLowerCase();
  if (!raw) return null;
  if (raw === "restaurant" || raw === "restaurants") return "dinner";
  if (raw === "lounge" || raw === "lounges") return "lounge";
  if (raw === "event" || raw === "events") return "event";
  return raw;
}

export function unavailableStatusLine(status: CustomerAvailability): string {
  if (status === "Sold Out") return "This experience is currently unavailable. Sold Out.";
  if (status === "Availability Not Confirmed") {
    return "This experience is currently unavailable. Availability Not Confirmed.";
  }
  return "This experience is currently unavailable.";
}

/** Listing-stored or approved-category Wingman fare when Available. Concerts stay unpriced. */
export function realPriceLabel(input: {
  venue?: string | null;
  title?: string | null;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
  startsAt?: string | null;
  priceText?: string | null;
  priceMinCents?: number | null;
  experiencePriceCents?: number | null;
  availability: CustomerAvailability;
}): string | null {
  const slug = experienceSlugForNight(input);
  const listingCents = resolveListingPriceCents({
    slug,
    experiencePriceCents: input.experiencePriceCents,
  });
  if (slug && input.availability === "Available" && hasStoredExperiencePrice(listingCents)) {
    return customerFareText({ cents: listingCents, slug });
  }
  return storedPrice(input);
}

function storedPrice(input: { priceText?: string | null; priceMinCents?: number | null }): string | null {
  const text = String(input.priceText ?? "").trim();
  if (text) return text;
  if (typeof input.priceMinCents === "number" && Number.isFinite(input.priceMinCents) && input.priceMinCents > 0) {
    return dollarsFromCents(input.priceMinCents);
  }
  return null;
}

export function realTimeLabel(localTimeText?: string | null, startsAt?: string | null): string | null {
  const raw = String(localTimeText ?? "").trim();
  if (/tbd|tba|unknown/i.test(raw)) return "Time TBA";
  if (raw && !/check source/i.test(raw)) {
    const match = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return raw;
    const hour = Number(match[1]);
    const mer = hour >= 12 ? "PM" : "AM";
    const hour12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${hour12}:${match[2]} ${mer}`;
  }
  const start = parseStart(startsAt);
  if (!start) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(start);
}

function sameText(left?: string | null, right?: string | null): boolean {
  const a = String(left ?? "").trim().toLowerCase();
  const b = String(right ?? "").trim().toLowerCase();
  return Boolean(a && b && a === b);
}

function miles(aLat?: number | null, aLng?: number | null, bLat?: number | null, bLng?: number | null): number | null {
  if ([aLat, aLng, bLat, bLng].some((value) => typeof value !== "number" || !Number.isFinite(value))) return null;
  const earth = 3958.8;
  const dLat = ((bLat! - aLat!) * Math.PI) / 180;
  const dLng = ((bLng! - aLng!) * Math.PI) / 180;
  const lat1 = (aLat! * Math.PI) / 180;
  const lat2 = (bLat! * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)));
}

function nearScore(current: AlternativeListing, candidate: AlternativeListing): number {
  if (sameText(current.neighborhood, candidate.neighborhood)) return 2;
  if (sameText(current.area, candidate.area)) return 1;
  return 0;
}

/**
 * Other Available experiences in the same category.
 * Same date first, then a nearer stored location. Duplicate ids collapse to one row.
 */
export function rankAvailableAlternatives(
  current: AlternativeListing & {
    venue?: string | null;
    title?: string | null;
    category?: string | null;
    eventType?: string | null;
    placeCategory?: string | null;
  },
  events: AlternativeListing[],
  limit = 6,
): RankedAlternative[] {
  const category = listingCategoryKey({
    venue: current.venue ?? current.venueName,
    title: current.title ?? current.name,
    category: current.category,
    eventType: current.eventType,
    placeCategory: current.placeCategory,
  });
  if (!category) return [];
  const seen = new Set<string>([current.id]);
  const ranked = events
    .filter((event) => event.id && !seen.has(event.id))
    .filter((event) => (event.customerStatus ?? "Available") === "Available")
    .filter((event) => listingCategoryKey(event) === category)
    .map((event) => {
      seen.add(event.id);
      const sameDate = sameText(current.localDate, event.localDate);
      const distance = miles(current.latitude, current.longitude, event.latitude, event.longitude);
      const score = (sameDate ? 100 : 0) + nearScore(current, event) * 10 - (distance ?? 50);
      const when = [event.localDate, realTimeLabel(event.localTimeText, event.startsAt)].filter(Boolean).join(" · ");
      return {
        id: event.id,
        href: `/experience/${encodeURIComponent(event.id)}`,
        name: String(event.name || event.venueName || "Experience"),
        venueName: String(event.venueName || event.name || "Miami"),
        whenLabel: when || "Time listed on the experience",
        reason: sameDate ? "Same night" : distance != null && distance < 5 ? "Nearby" : "Same category",
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return ranked.map(({ score: _score, ...rest }) => rest);
}
