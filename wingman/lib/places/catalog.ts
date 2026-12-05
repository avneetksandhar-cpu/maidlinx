export const PLACE_CATEGORIES = [
  "nightlife",
  "dining",
  "rooftops",
  "beach_clubs",
  "yacht",
  "live_music",
  "sports",
  "culture",
  "day",
  "private",
] as const;

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  nightlife: "Nightlife",
  dining: "Dining",
  rooftops: "Rooftops",
  beach_clubs: "Beach Clubs",
  yacht: "Yachts",
  live_music: "Live Music",
  sports: "Sports",
  culture: "Culture",
  day: "Day Experiences",
  private: "Private Experiences",
};

/**
 * Customer Discover / Search explore chips — Nightclub(s), Dinner, Yacht(s) only.
 * Legacy rooftops / beach_clubs stay in PLACE_CATEGORIES for admin + data mapping.
 */
export const CUSTOMER_EXPLORE_CATEGORIES = ["nightlife", "dining", "yacht"] as const;
export type CustomerExploreCategory = (typeof CUSTOMER_EXPLORE_CATEGORIES)[number];

export function isCustomerExploreCategory(value: string): value is CustomerExploreCategory {
  return (CUSTOMER_EXPLORE_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Venues Discover may list: dinners, nightclubs, and yachts.
 * Rooftops, beach clubs, and live music stay under nightclubs.
 */
export const CUSTOMER_CATALOG_PLACE_CATEGORIES = [
  "nightlife",
  "dining",
  "yacht",
  "rooftops",
  "beach_clubs",
  "live_music",
] as const;

/** Map legacy place categories into the customer-facing set (hide Rooftop / Beach Club). */
export function toCustomerExploreCategory(category: string): CustomerExploreCategory | null {
  if (category === "rooftops" || category === "beach_clubs" || category === "live_music") return "nightlife";
  if (isCustomerExploreCategory(category)) return category;
  return null;
}

/** Labels shown on customer place cards / detail — never "Rooftops" / "Beach Clubs". */
export function customerPlaceCategoryLabel(category: string): string {
  const mapped = toCustomerExploreCategory(category);
  if (mapped === "nightlife") return "Nightclubs";
  if (mapped === "dining") return "Dinner";
  if (mapped === "yacht") return "Yachts";
  return "Miami";
}

export const CONTENT_STATUSES = ["VERIFIED", "NEEDS_REVIEW", "UNVERIFIED"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const RESERVATION_STATUSES = ["NOT_RESERVABLE", "REQUEST_ONLY", "RESERVABLE"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const PLACE_DISCLAIMER = "Discovery listing. Not a Wingman partner.";

export function isPlaceCategory(value: string): value is PlaceCategory {
  return (PLACE_CATEGORIES as readonly string[]).includes(value);
}
