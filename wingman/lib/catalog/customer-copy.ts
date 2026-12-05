import { fixedPartySize, partySizeGuests } from "@/lib/catalog/party-size";
import { CATEGORY_SEED_DEFAULTS, chargesPerGuest, dollarsFromCents, hasStoredExperiencePrice, presentListingPrice, type AgreedSlug } from "@/lib/catalog/pricing";
import type { CatalogProduct } from "@/lib/catalog/types";

/** Catalog seed in db/migrations/012_mvp_catalog_orders.sql. Shown when the stored yacht line is only the placeholder. */
export const HOSTED_YACHT_GETS_YOU =
  "A hosted yacht experience at the base price. Includes your Wingman for the outing. Your Wingman is assigned after you pay.";

/** Catalog seed in db/migrations/012_mvp_catalog_orders.sql. Shown when no non-placeholder dinner line is stored. */
export const HOSTED_DINNER_GETS_YOU =
  "A hosted dinner experience for 1 or 2 people. Includes your Wingman for the evening. Your Wingman is assigned after you pay.";

/** Catalog seed in db/migrations/012_mvp_catalog_orders.sql, plus the seed line for costs that stay separate. */
export const HOSTED_NIGHTCLUB_GETS_YOU =
  "A hosted nightclub experience. Includes your Wingman for the night and one drink: Tequila, Vodka, or Cognac. Your Wingman is assigned after you pay. Extra drinks, bottles, food, upgrades, and other purchases are separate.";

const GENERIC_INCLUSION = /wingman experience and listed inclusions|hosted (nightclub|yacht) fare/i;

/** Stored inclusion lines only. Placeholder copy and other categories are not filled in. */
export function storedInclusionLines(copy: string | null | undefined): string[] {
  const trimmed = String(copy ?? "").trim();
  if (!trimmed || GENERIC_INCLUSION.test(trimmed)) return [];
  return trimmed
    .split(/\n+/)
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter((line) => line.length > 0 && !GENERIC_INCLUSION.test(line));
}

/** Stored inclusion copy only. Generic placeholder text is not shown as a benefit. */
export function experienceInclusions(product: Pick<CatalogProduct, "includedCopy" | "maxGuests">) {
  const lines = storedInclusionLines(product.includedCopy);
  if (lines.length === 0) return [];
  if (product.maxGuests != null) lines.push(`Up to ${product.maxGuests} guests`);
  return lines;
}

/** Dollar line for a stored listing/catalog fare, else the Andy-approved category seed (fallback only). */
export function fareGetsYou(
  slug: AgreedSlug,
  includedCopy: string | null | undefined,
  priceCents?: number | null,
) {
  const stored = hasStoredExperiencePrice(priceCents)
    ? priceCents
    : CATEGORY_SEED_DEFAULTS[slug].priceCents;
  if (!hasStoredExperiencePrice(stored)) {
    return {
      heading: "Price not set",
      inclusions: storedInclusionLines(includedCopy),
      perPerson: chargesPerGuest(slug),
      priceLabel: null as string | null,
      priceCents: null as number | null,
    };
  }
  const amount = dollarsFromCents(stored);
  const perPerson = chargesPerGuest(slug);
  return {
    heading: `What ${amount} gets you`,
    inclusions: storedInclusionLines(includedCopy),
    perPerson,
    priceLabel: customerFareText({
      cents: stored,
      slug,
      priceType: perPerson ? "per_person" : "per_booking",
    }),
    priceCents: stored,
  };
}

export function experienceNextStep() {
  return "Select this experience, choose your group, and continue to checkout.";
}

/** Discover and detail price. Dinner, nightclub, and yacht stay one booking total. */
export function customerFareText(input: {
  cents: number | null | undefined;
  slug?: string | null;
  priceType?: unknown;
}): string {
  if (!hasStoredExperiencePrice(input.cents)) return "";
  const presented = presentListingPrice({
    slug: input.slug,
    experiencePriceCents: input.cents,
    priceType: input.priceType,
    maxGuests: fixedPartySize(input.slug) ?? 2,
  });
  if (!presented.cents) return "";
  const amount = dollarsFromCents(presented.cents);
  const fixed = fixedPartySize(input.slug);
  if (fixed != null) return `${amount} total · ${partySizeGuests(fixed)}`;
  if (presented.mode === "custom") return `${amount} total`;
  if (presented.perPerson) return `${amount} per person`;
  return `${amount} total · up to ${presented.maxGuests} guests`;
}

/** Link under the price. Standard yacht and dinner use Andy's exact labels. */
export function getsYouLinkLabel(input: {
  cents: number | null | undefined;
  slug?: string | null;
  perPerson: boolean;
}): string | null {
  if (input.slug !== "yacht" && input.slug !== "dinner") return null;
  if (!hasStoredExperiencePrice(input.cents)) return null;
  if (input.slug === "yacht" && input.cents === 40_000) return "What your $400 gets you";
  if (input.slug === "dinner" && input.cents === 45_000 && !input.perPerson) return "What your $450 gets you";
  const amount = dollarsFromCents(input.cents);
  return input.perPerson ? `What your ${amount} per person gets you` : `What your ${amount} gets you`;
}

/** Category description plus any extra lines stored on this listing. Placeholder catalog copy is not repeated. */
export function getsYouBody(input: {
  slug?: string | null;
  catalogCopy?: string | null;
  listingCopy?: string | null;
}): { body: string; inclusions: string[] } {
  const catalog = storedInclusionLines(input.catalogCopy);
  const listing = storedInclusionLines(input.listingCopy);
  const fallback =
    input.slug === "yacht"
      ? HOSTED_YACHT_GETS_YOU
      : input.slug === "dinner"
        ? HOSTED_DINNER_GETS_YOU
        : input.slug === "nightclub"
          ? HOSTED_NIGHTCLUB_GETS_YOU
          : "";
  const keep = (line: string) => input.slug !== "yacht" || !/\b(concert|admission|tickets?|tables?)\b/i.test(line);
  const bodySource = (catalog.length > 0 ? catalog.join("\n") : fallback)
    .split("\n")
    .filter(keep)
    .join("\n");
  const body = bodySource || (input.slug === "yacht" ? HOSTED_YACHT_GETS_YOU : fallback);
  const inclusions = listing.filter((line) => keep(line) && line !== body && !body.includes(line));
  return { body, inclusions };
}
