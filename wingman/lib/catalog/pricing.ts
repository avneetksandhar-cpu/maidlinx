import { fixedPartySize } from "@/lib/catalog/party-size";
import type { CartItemInput } from "@/lib/catalog/types";

export type PriceType = "per_person" | "per_booking";

/**
 * Andy PDF category fares for Wingman experiences (seed / last-resort fallback ONLY).
 *
 * Source of truth precedence at checkout (server-enforced):
 *   1. `events.experience_price_cents` — per-listing admin override
 *   2. `experience_catalog.price_cents` — admin-editable category price (+ `price_type`)
 *   3. These seeds — used ONLY when neither of the above has a price.
 *
 * Standard fares: Nightclub $500 total per booking (1 guest) ·
 * Dinner $450 total per booking (1 or 2 guests) · Yacht the listing total (1 guest).
 * Concerts / VIP / specials never inherit these amounts unless their own listing
 * is classified as that agreed category (never silent nightclub reclassification).
 */
export const CATEGORY_SEED_DEFAULTS = {
  dinner: { priceCents: 45_000 as number | null, perPerson: false, currency: "usd" },
  yacht: { priceCents: 40_000 as number | null, perPerson: false, currency: "usd" },
  nightclub: { priceCents: 50_000 as number | null, perPerson: false, currency: "usd" },
} as const;

export type AgreedSlug = keyof typeof CATEGORY_SEED_DEFAULTS;

/**
 * Historical name kept for imports. Matches CATEGORY_SEED_DEFAULTS.
 * Nightclub $500 total for 1 guest · Dinner $450 total for 1 or 2 guests · Yacht the listing total for 1 guest.
 * Pool Party and other categories still use the existing 1-or-2 guest choice.
 */
export const AGREED_FARES: Record<
  AgreedSlug,
  { priceCents: number | null; perPerson: boolean }
> = {
  dinner: { priceCents: 45_000, perPerson: false },
  yacht: { priceCents: 40_000, perPerson: false },
  nightclub: { priceCents: 50_000, perPerson: false },
};

export function isAgreedSlug(slug: string | null | undefined): slug is AgreedSlug {
  return slug === "nightclub" || slug === "dinner" || slug === "yacht";
}

/** Seed price type for a slug. Dinner, nightclub, and yacht are one total per booking. */
export function priceTypeForSlug(slug: string | null | undefined): PriceType {
  if (isAgreedSlug(slug)) {
    return CATEGORY_SEED_DEFAULTS[slug].perPerson ? "per_person" : "per_booking";
  }
  return "per_booking";
}

export function isPriceType(value: unknown): value is PriceType {
  return value === "per_person" || value === "per_booking";
}

/** Dinner, nightclub, and yacht are one total per booking. They are not multiplied by party size. */
export function chargesPerGuest(slug: string | null | undefined): boolean {
  return priceTypeForSlug(slug) === "per_person" && isAgreedSlug(slug);
}

/**
 * Whether this listing multiplies by guest count.
 * Dinner, nightclub, and yacht stay one total, including a custom amount on that listing.
 * Pool Party and other categories keep their existing price type.
 */
export function productChargesPerGuest(product: {
  slug: string;
  priceType?: PriceType | null;
  priceCents?: number | null;
}): boolean {
  if (isAgreedSlug(product.slug) || product.priceCents != null) {
    return presentListingPrice({
      slug: product.slug,
      experiencePriceCents: product.priceCents,
      priceType: product.priceType,
    }).perPerson;
  }
  if (isPriceType(product.priceType)) return product.priceType === "per_person";
  return chargesPerGuest(product.slug);
}

/** Unit label for customer copy: "per person" or "per booking". */
export function priceTypeLabel(type: PriceType): string {
  return type === "per_person" ? "per person" : "per booking";
}

/** Customer label for a fare: "$400 total" or "$450 per booking · up to 2 people". */
export function fareUnitLabel(amount: string, perPerson: boolean, maxGuests: number | null = 2): string {
  if (perPerson) return `${amount} per person`;
  return maxGuests != null ? `${amount} per booking · up to ${maxGuests} people` : `${amount} per booking`;
}

export function categorySeedPriceCents(slug: string | null | undefined): number | null {
  if (!isAgreedSlug(slug)) return null;
  const seed = CATEGORY_SEED_DEFAULTS[slug].priceCents;
  return typeof seed === "number" && seed >= 1 ? seed : null;
}

/**
 * Unit cents for a line charge. Listing/catalog stored price only —
 * never replaced by a category AGREED_FARES override once resolved.
 */
export function listingUnitCents(storedCents: number): number {
  if (!Number.isInteger(storedCents) || storedCents < 1) {
    throw new Error("The fare is not set on the server.");
  }
  return storedCents;
}

/** @deprecated Prefer listingUnitCents — category overrides are removed. */
export function agreedUnitCents(slug: string | null | undefined, catalogCents: number): number {
  void slug;
  return listingUnitCents(catalogCents);
}

export function hasStoredExperiencePrice(cents: unknown): cents is number {
  return typeof cents === "number" && Number.isInteger(cents) && cents >= 1;
}

export type ListingPriceMode = "category" | "custom";

/** Category rate: dinner $450 total, nightclub $500 total, yacht $400 total. */
export function categoryRate(slug: string | null | undefined): {
  cents: number;
  perPerson: boolean;
  priceType: PriceType;
} | null {
  if (!isAgreedSlug(slug)) return null;
  const seed = CATEGORY_SEED_DEFAULTS[slug];
  if (typeof seed.priceCents !== "number" || seed.priceCents < 1) return null;
  return {
    cents: seed.priceCents,
    perPerson: seed.perPerson,
    priceType: seed.perPerson ? "per_person" : "per_booking",
  };
}

/**
 * Custom means this listing stores its own amount.
 * A stored amount that still matches the category rate stays "category", so opening
 * the editor does not rewrite existing events.
 */
export function listingPriceMode(input: {
  slug: string | null | undefined;
  experiencePriceCents?: number | null;
  priceType?: unknown;
}): ListingPriceMode {
  const cents = input.experiencePriceCents == null ? null : Number(input.experiencePriceCents);
  if (!hasStoredExperiencePrice(cents)) return "category";
  const rate = categoryRate(input.slug);
  if (!rate) return "custom";
  // The standard amount stays the category fare. A stored per-person flag on the
  // $500 nightclub fare is the old seed, not a custom per-person price.
  if (cents === rate.cents) return "category";
  return "custom";
}

/** Dollars field → integer cents. Null when the field is empty or not a positive amount. */
export function customTotalCents(dollars: string): number | null {
  const amount = Number(dollars);
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  return Number.isInteger(cents) && cents >= 1 ? cents : null;
}

/**
 * What the customer should see. Custom prices are the total for one booking.
 * Category mode uses the category rate, including when the stored cents still match it.
 */
export function presentListingPrice(input: {
  slug: string | null | undefined;
  experiencePriceCents?: number | null;
  priceType?: unknown;
  maxGuests?: number | null;
  catalogPriceCents?: number | null;
  explicitOverride?: boolean;
}): { mode: ListingPriceMode; cents: number | null; perPerson: boolean; maxGuests: number } {
  const fixed = fixedPartySize(input.slug);
  const maxGuests = fixed ?? (input.maxGuests != null && input.maxGuests >= 1 ? input.maxGuests : 2);
  const inherits = listingInheritsCategory(input);
  if (!inherits && hasStoredExperiencePrice(input.experiencePriceCents)) {
    return {
      mode: "custom",
      cents: input.experiencePriceCents,
      perPerson: fixed != null ? false : input.slug === "yacht" && input.priceType !== "per_booking",
      maxGuests,
    };
  }
  const rate = categoryRate(input.slug === "nightlife" ? "nightclub" : input.slug);
  const catalog = hasStoredExperiencePrice(input.catalogPriceCents) ? input.catalogPriceCents : null;
  return {
    mode: "category",
    cents: catalog ?? rate?.cents ?? null,
    perPerson: fixed != null ? false : (rate?.perPerson ?? false),
    maxGuests,
  };
}

/**
 * Server price for a listing: per-listing admin override first, then the admin-editable
 * catalog price, and only then CATEGORY_SEED_DEFAULTS (never wins over admin data).
 * Concerts and unmatched categories stay null (no silent $500).
 */
/** True when an admin saved this listing's own price. A matching number alone is not an override. */
export function explicitListingPrice(locked: unknown): boolean {
  return Array.isArray(locked) && locked.includes("experiencePrice");
}

/**
 * What the customer is charged.
 * An explicit listing price wins. A stored amount that only matches the category
 * rate follows the live catalog, so a default change does not require a rewrite.
 * Pool Party and other custom amounts stay on the stored listing price.
 */
export function resolveListingPriceCents(input: {
  slug: string | null | undefined;
  experiencePriceCents?: number | null;
  /** `experience_catalog.price_cents` for this slug (admin-editable). */
  catalogPriceCents?: number | null;
  /** Set when staff saved a listing price on purpose (admin_locked_fields). */
  explicitOverride?: boolean;
}): number | null {
  const stored = hasStoredExperiencePrice(input.experiencePriceCents) ? input.experiencePriceCents : null;
  if (input.explicitOverride && stored != null) return stored;
  const mode = listingPriceMode({ slug: input.slug, experiencePriceCents: stored });
  const catalog = hasStoredExperiencePrice(input.catalogPriceCents) ? input.catalogPriceCents : null;
  if (mode === "custom" && stored != null) return stored;
  if ((isAgreedSlug(input.slug) || input.slug === "nightlife") && catalog != null) return catalog;
  if (stored != null) return stored;
  if (input.slug === "dinner" || input.slug === "yacht" || input.slug === "nightclub" || input.slug === "nightlife") {
    return categorySeedPriceCents(input.slug === "nightlife" ? "nightclub" : input.slug);
  }
  return null;
}

/** Category vs custom for the settings list. Inspects the stored price, not just the number. */
export function listingInheritsCategory(input: {
  slug: string | null | undefined;
  experiencePriceCents?: number | null;
  catalogPriceCents?: number | null;
  explicitOverride?: boolean;
}): boolean {
  if (input.explicitOverride && hasStoredExperiencePrice(input.experiencePriceCents)) return false;
  const stored = input.experiencePriceCents == null ? null : Number(input.experiencePriceCents);
  if (!hasStoredExperiencePrice(stored)) return true;
  if (listingPriceMode({ slug: input.slug, experiencePriceCents: stored }) === "category") return true;
  const catalog = input.catalogPriceCents == null ? null : Number(input.catalogPriceCents);
  return hasStoredExperiencePrice(catalog) && stored === catalog && (isAgreedSlug(input.slug) || input.slug === "nightlife");
}

export function normalizeStripeCurrency(value: string | null | undefined): string {
  const raw = String(value ?? "usd").trim().toLowerCase();
  if (!/^[a-z]{3}$/.test(raw)) return "usd";
  return raw;
}

export function experienceLineCharge(
  product: { slug: string; priceCents: number; priceType?: PriceType | null },
  guestCount: number,
): { perPerson: boolean; unitCents: number; guestCount: number; lineCents: number } {
  const unitCents = listingUnitCents(product.priceCents);
  if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 2) {
    throw new Error("Guest count must be 1 or 2.");
  }
  if (!productChargesPerGuest(product)) {
    return {
      perPerson: false,
      unitCents,
      guestCount,
      lineCents: unitCents,
    };
  }
  return {
    perPerson: true,
    unitCents,
    guestCount,
    lineCents: unitCents * guestCount,
  };
}

export function dollarsFromCents(cents: number, currency = "USD"): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  });
}

/** "$500 × 3 guests = $1,500". Quantity is a separate booking and is not folded into this line. */
export function guestFareLabel(charge: {
  perPerson: boolean;
  unitCents: number;
  guestCount: number;
  lineCents: number;
}): string | null {
  if (!charge.perPerson) return null;
  const people = charge.guestCount === 1 ? "guest" : "guests";
  return `${dollarsFromCents(charge.unitCents)} × ${charge.guestCount} ${people} = ${dollarsFromCents(charge.lineCents)}`;
}

export function cartLineCharge(
  product: { slug: string; priceCents: number; priceType?: PriceType | null } | null,
  item: Pick<CartItemInput, "guestCount" | "quantity">,
) {
  if (!product) return null;
  if (!hasStoredExperiencePrice(product.priceCents)) return null;
  const charge = experienceLineCharge(product, item.guestCount);
  const bookings = Math.max(1, item.quantity ?? 1);
  return {
    ...charge,
    bookings,
    totalCents: charge.lineCents * bookings,
    label: guestFareLabel(charge),
  };
}
