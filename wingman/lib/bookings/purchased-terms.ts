/**
 * Terms frozen on the booking at checkout.
 * Public listing edits must not replace these. An admin meeting-instruction
 * update is stored separately and wins over the purchased instructions.
 */

export type PurchasedSnapshot = {
  included: string | null;
  instructions: string | null;
  address: string | null;
  amountCents: number | null;
  currency: string;
  guestCount: number | null;
  experienceName: string | null;
  venueName: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return null;
}

function clean(value: unknown, max = 800): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

export function readPurchasedTerms(plan: unknown): PurchasedSnapshot | null {
  const purchased = asRecord(asRecord(plan)?.purchased);
  if (!purchased) return null;
  const cents = Number(purchased.amountCents);
  const guests = Number(purchased.guestCount);
  return {
    included: clean(purchased.included),
    instructions: clean(purchased.instructions),
    address: clean(purchased.address, 300),
    amountCents: Number.isInteger(cents) && cents >= 0 ? cents : null,
    currency: (clean(purchased.currency, 8) ?? "usd").toLowerCase(),
    guestCount: Number.isInteger(guests) && guests >= 1 ? guests : null,
    experienceName: clean(purchased.experienceName, 200),
    venueName: clean(purchased.venueName, 200),
  };
}

/** Admin override, otherwise the instructions saved when the booking was created. */
export function meetingInstructionsForCustomer(plan: unknown): string | null {
  const override = clean(asRecord(plan)?.meetingInstructions);
  if (override) return override;
  return readPurchasedTerms(plan)?.instructions ?? null;
}

/**
 * Confirmed bookings keep the purchased inclusion text.
 * A live listing description is used only before the booking has a snapshot and is not yet settled.
 */
export function includedForCustomer(plan: unknown, liveIncluded: string | null, settled: boolean): string | null {
  const purchased = readPurchasedTerms(plan)?.included ?? null;
  if (readPurchasedTerms(plan)) return purchased;
  if (settled) return null;
  return clean(liveIncluded);
}

/** Venue address on file, then the address saved with the purchase. */
export function addressForCustomer(venueAddress: string | null | undefined, plan: unknown): string | null {
  const stored = venueAddress?.trim();
  if (stored) return stored;
  return readPurchasedTerms(plan)?.address ?? null;
}

/** Customer-safe profile photo. Operator paths and inline data URLs stay off the booking. */
export function publicWingmanPhoto(url: string | null | undefined): string | null {
  const value = url?.trim() ?? "";
  if (!value || value.startsWith("data:")) return null;
  if (value.startsWith("/photos/")) return value.split(/[?#]/)[0] || null;
  if (/^https:\/\//i.test(value)) return value;
  return null;
}

/** Public file URL, or the booking-scoped photo route when the only copy is a private profile photo. */
export function customerWingmanPhoto(bookingId: string, url: string | null | undefined, authorized: boolean): string | null {
  if (!authorized || !bookingId) return null;
  const pub = publicWingmanPhoto(url);
  if (pub) return pub;
  const stored = url?.trim() ?? "";
  if (stored.startsWith("/api/host/photos/")) return `/api/bookings/${bookingId}/wingman-photo`;
  return null;
}

export function publicWingmanBio(bio: string | null | undefined, authorized: boolean): string | null {
  if (!authorized) return null;
  return clean(bio, 600);
}

const SETTLED = new Set([
  "paid",
  "awaiting_wingman_assignment",
  "wingman_assigned",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "refunded",
  "disputed",
]);

export function moneyLabel(cents: number, currency = "usd"): string {
  const code = currency.trim().toUpperCase() || "USD";
  try {
    return (cents / 100).toLocaleString("en-US", { style: "currency", currency: code });
  } catch {
    return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  }
}

export function bookingTermsAreSettled(status: string, paymentStatus: string | null | undefined): boolean {
  if (paymentStatus === "paid" || paymentStatus === "refunded" || paymentStatus === "partially_refunded") return true;
  return SETTLED.has(status);
}
