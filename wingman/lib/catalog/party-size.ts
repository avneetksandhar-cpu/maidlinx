import { bookingNeedsPayment } from "@/lib/orders/payment-state";

/**
 * Nightclub and yacht are exactly 1 person.
 * Dinner allows 1 or 2 people. The listed price is the booking total either way.
 * Pool Party and every other category keep the existing 1-or-2 choice.
 * The listed price is not multiplied by party size for dinner, nightclub, or yacht.
 */

export function fixedPartySize(slug: string | null | undefined): number | null {
  const key = String(slug ?? "").trim().toLowerCase();
  if (key === "nightclub" || key === "nightlife") return 1;
  if (key === "yacht") return 1;
  return null;
}

export function partySizeWords(count: number): string {
  return count === 1 ? "1 person" : `${count} people`;
}

export function partySizeGuests(count: number): string {
  return count === 1 ? "1 guest" : `${count} guests`;
}

/**
 * Seats one non-cancelled booking occupies.
 * Nightclub and yacht use 1 seat. Dinner and every other category use the stored guest count.
 */
export function occupiedSeats(category: string | null | undefined, storedGuests: number): number {
  const fixed = fixedPartySize(category);
  if (fixed != null) return fixed;
  const guests = Number(storedGuests);
  return Number.isInteger(guests) && guests > 0 ? guests : 0;
}

/**
 * SQL for occupied seats. Pass column expressions we control, never request input.
 * Cancelled and refunded rows are excluded by the caller.
 */
export function occupiedSeatsSql(categorySql: string, guestsSql: string): string {
  return `CASE
    WHEN lower(coalesce(${categorySql}, '')) IN ('nightclub', 'nightlife') THEN 1
    WHEN lower(coalesce(${categorySql}, '')) = 'yacht' THEN 1
    ELSE coalesce(${guestsSql}, 0)
  END`;
}

export function partySizeMismatch(slug: string | null | undefined, guestCount: number): string | null {
  const fixed = fixedPartySize(slug);
  if (fixed == null) return null;
  if (guestCount === fixed) return null;
  return fixed === 1 ? "This booking is for 1 person." : "This booking is for 2 people.";
}

type PartyItem = {
  catalogSlug?: string | null;
  guestCount: number;
  groupComposition?: string | null;
  eventTitle?: string | null;
  experienceName?: string | null;
};

/** Snap a cart line to a locked category size. Dinner, Pool Party, and other choices stay as selected. */
export function normalizePartyItem<T extends PartyItem>(item: T): { item: T; adjusted: boolean } {
  const fixed = fixedPartySize(item.catalogSlug);
  if (fixed == null) return { item, adjusted: false };
  const groupComposition = fixed >= 2 ? item.groupComposition ?? null : null;
  const adjusted = item.guestCount !== fixed || (fixed < 2 && Boolean(item.groupComposition));
  if (!adjusted) return { item, adjusted: false };
  return {
    item: { ...item, guestCount: fixed, groupComposition },
    adjusted: true,
  };
}

/** Pool Party stays a choice even if an older catalog slug says nightclub. */
export function listingPartyCategory(input: {
  catalogSlug?: string | null;
  experienceCategory?: string | null;
}): string | null {
  const experience = String(input.experienceCategory ?? "").trim().toLowerCase();
  if (experience === "pool_party") return "pool_party";
  const catalog = String(input.catalogSlug ?? "").trim().toLowerCase();
  return catalog || experience || null;
}

/**
 * Unpaid bookings show the required party size before payment.
 * Paid and completed bookings keep the guest count stored on the row.
 */
export function displayedGuestCount(input: {
  catalogSlug?: string | null;
  experienceCategory?: string | null;
  stored: number | null | undefined;
  status?: string | null;
  paymentStatus?: string | null;
}): number | null {
  if (input.stored == null || !Number.isInteger(Number(input.stored))) return input.stored ?? null;
  const fixed = fixedPartySize(listingPartyCategory(input));
  if (fixed == null) return Number(input.stored);
  if (bookingNeedsPayment({ status: input.status, paymentStatus: input.paymentStatus })) return fixed;
  return Number(input.stored);
}

export function unpaidPartyNote(input: {
  catalogSlug?: string | null;
  experienceCategory?: string | null;
  stored: number | null | undefined;
  status?: string | null;
  paymentStatus?: string | null;
}): string | null {
  if (input.stored == null || !Number.isInteger(Number(input.stored))) return null;
  const fixed = fixedPartySize(listingPartyCategory(input));
  if (fixed == null || Number(input.stored) === fixed) return null;
  if (!bookingNeedsPayment({ status: input.status, paymentStatus: input.paymentStatus })) return null;
  return `Party size updated to ${partySizeWords(fixed)}.`;
}

export function partyAdjustmentNote(item: PartyItem, nextCount: number): string {
  const name = item.eventTitle || item.experienceName || "This booking";
  return `${name}: party size updated to ${partySizeWords(nextCount)}.`;
}
