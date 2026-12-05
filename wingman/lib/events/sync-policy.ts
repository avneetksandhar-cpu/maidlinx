/**
 * Automated Miami discovery sync policy.
 * Catalog stays on Neon. No scrape. No invented bookable prices.
 */

import type { NormalizedIncomingEvent, SourceSlug } from "@/lib/events/types";

export const SYNC_POLICY = {
  /** Vercel Hobby allows at most two crons. This repo schedules daily event-sync only. */
  hobbyCronLimit: 2,
  /** Configured schedule for full discovery sync (UTC). */
  dailyFullSyncCron: "0 9 * * *",
  /** Every-6-hours automatic refresh is BLOCKED on Hobby without dropping another cron. */
  sixHourCronStatus: "BLOCKED_HOBBY_LIMIT" as const,
  /** Operator Manual Refresh covers interim freshness. */
  manualRefreshPath: "/api/operator/sync",
} as const;

/** Fields automated adapters may refresh. Experience prices are never invented. */
export const AUTOMATED_REFRESH_FIELDS = [
  "name",
  "performer",
  "venueName",
  "startsAt",
  "localDate",
  "localTimeText",
  "endsAt",
  "officialSourceUrl",
  "neighborhood",
  "area",
  "category",
  "musicGenre",
  "eventType",
  "ageRequirement",
  "priceMinCents",
  "priceMaxCents",
  "priceText",
  "cancelled",
  "imageUrl",
] as const;

export type PricingStatus = "needs_price" | "has_price";

export function pricingStatusFromCents(cents: number | null | undefined): PricingStatus {
  return cents != null && Number.isInteger(cents) && cents >= 1 ? "has_price" : "needs_price";
}

/** Map discovery text into a booking category hint. Never assigns a price. */
export function discoverExperienceCategory(input: {
  name?: string | null;
  category?: string | null;
  eventType?: string | null;
  musicGenre?: string | null;
}): "nightclub" | "dinner" | "yacht" | null {
  const hay = `${input.name ?? ""} ${input.category ?? ""} ${input.eventType ?? ""} ${input.musicGenre ?? ""}`.toLowerCase();
  if (/\byacht\b|boat charter|vessel\b/.test(hay)) return "yacht";
  if (/\bdinner\b|restaurant|brunch|steakhouse|fine dining/.test(hay)) return "dinner";
  if (
    /\bnightclub\b|nightlife|afterparty|after party|rave|edm|dance|electronic|concert|festival|club\b|vip table/.test(
      hay,
    )
  ) {
    return "nightclub";
  }
  return null;
}

/** New automated rows are never auto-bookable. Incomplete rows stay in admin review (draft/pending). */
export function importDefaultsForSource(sourceSlug: SourceSlug): {
  discoveryStatus: "discovery_ready" | "draft";
  bookingStatus: "DISCOVERY_ONLY";
  importStatus: "pending" | "approved";
} {
  if (sourceSlug === "csv" || sourceSlug === "partner_feed") {
    return {
      discoveryStatus: "draft",
      bookingStatus: "DISCOVERY_ONLY",
      importStatus: "pending",
    };
  }
  if (sourceSlug === "ticketmaster" || sourceSlug === "predicthq") {
    // Discover-ready only when the caller also passes completeness checks (see importDefaultsForIncoming).
    return {
      discoveryStatus: "discovery_ready",
      bookingStatus: "DISCOVERY_ONLY",
      importStatus: "approved",
    };
  }
  return {
    discoveryStatus: "discovery_ready",
    bookingStatus: "DISCOVERY_ONLY",
    importStatus: "approved",
  };
}

/** Required listing fields for automated Discover publish. Missing → admin review queue. */
export function automatedListingIsComplete(incoming: NormalizedIncomingEvent): boolean {
  const hasCore =
    Boolean(incoming.name?.trim()) &&
    Boolean(incoming.venueName?.trim()) &&
    Boolean(incoming.localDate) &&
    Boolean(incoming.officialSourceUrl?.trim()) &&
    /^https?:\/\//i.test(incoming.officialSourceUrl);
  if (!hasCore) return false;
  const category = discoverExperienceCategory({
    name: incoming.name,
    category: incoming.category,
    eventType: incoming.eventType,
    musicGenre: incoming.musicGenre,
  });
  const hasPhoto = Boolean(incoming.imageUsageVerified && incoming.imageUrl && !isBannedStockPhotoUrl(incoming.imageUrl));
  // Nightlife/dining/yacht hint OR an authorized photo — otherwise hold for Andy review.
  return Boolean(category) || hasPhoto;
}

export function importDefaultsForIncoming(incoming: NormalizedIncomingEvent): {
  discoveryStatus: "discovery_ready" | "draft";
  bookingStatus: "DISCOVERY_ONLY";
  importStatus: "pending" | "approved";
} {
  const base = importDefaultsForSource(incoming.sourceSlug);
  if (incoming.cancelled) {
    return { ...base, bookingStatus: "DISCOVERY_ONLY" };
  }
  if (incoming.sourceSlug === "csv" || incoming.sourceSlug === "partner_feed") return base;
  if (!automatedListingIsComplete(incoming)) {
    return {
      discoveryStatus: "draft",
      bookingStatus: "DISCOVERY_ONLY",
      importStatus: "pending",
    };
  }
  return base;
}

export function isBannedStockPhotoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const path = url.split("?")[0]?.toLowerCase() ?? "";
  return path.endsWith("/liv.jpg") || path.endsWith("/e11even.jpg") || /\/liv\.jpg$|\/e11even\.jpg$/.test(path);
}

/**
 * Decide whether an automated image may replace the stored one.
 * Never overwrite admin-locked or admin-approved photos with worse/unauthorized art.
 */
export function shouldApplyAutomatedImage(input: {
  lockedFields: string[];
  existingVerified: boolean;
  existingUrl: string | null;
  existingAttribution: string | null;
  incomingVerified: boolean;
  incomingUrl: string | null;
}): boolean {
  if (input.lockedFields.includes("imageUrl") || input.lockedFields.includes("imageAttribution")) {
    return false;
  }
  if (!input.incomingVerified || !input.incomingUrl) return false;
  if (isBannedStockPhotoUrl(input.incomingUrl)) return false;
  if (!input.existingVerified || !input.existingUrl) return true;
  if (isBannedStockPhotoUrl(input.existingUrl)) return true;
  const attribution = (input.existingAttribution ?? "").toLowerCase();
  // Admin / licensed venue photos stay until an operator unlocks them.
  if (attribution.includes("admin") || attribution.includes("licensed") || attribution.includes("operator")) {
    return false;
  }
  // Non-provider verified art (official venue photographs, operator uploads) must stay put.
  if (!isAuthorizedTicketmasterHostUrl(input.existingUrl)) {
    return false;
  }
  if (!isAuthorizedTicketmasterHostUrl(input.incomingUrl)) return false;
  // A different Ticketmaster artwork id is a newer official poster. The same
  // artwork in another size stays as stored so sync does not swap the card JPEG.
  const current = ticketmasterArtworkId(input.existingUrl);
  const next = ticketmasterArtworkId(input.incomingUrl);
  return Boolean(current && next && current !== next);
}

/** Stable Ticketmaster DAM artwork id, ignoring the rendition suffix. */
export function ticketmasterArtworkId(url: string): string | null {
  const match = url.match(/\/dam\/a\/[a-z0-9]{2,8}\/([0-9a-f-]{16,})_/i);
  return match?.[1]?.toLowerCase() ?? null;
}

function isAuthorizedTicketmasterHostUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === "s1.ticketm.net" ||
      host === "s1.ticketmaster.com" ||
      host === "media.ticketmaster.com" ||
      host === "ticketmaster.com" ||
      host === "www.ticketmaster.com"
    );
  } catch {
    return false;
  }
}

export function stripInventedExperiencePrice(incoming: NormalizedIncomingEvent): NormalizedIncomingEvent {
  // Ticket/list price ranges from sources are display-only (price_* columns).
  // Wingman experience_price_cents is never set by automation.
  return incoming;
}

/**
 * Listings Andy created in the admin desk.
 * Daily sync re-emits the admin source so those rows are not marked missed;
 * it must not rewrite, hide, expire, or merge them into a feed.
 * `external_id` from create_event is `ADM-…`. Duplicates keep the admin source.
 */
export function isManualAdminListing(input: {
  sourceSlug?: string | null;
  externalId?: string | null;
}): boolean {
  if ((input.sourceSlug ?? "") === "admin") return true;
  return String(input.externalId ?? "").startsWith("ADM-");
}

/** SQL twin of isManualAdminListing. `alias` is the events table alias, or "" when unqualified. */
export function manualAdminEventSql(alias = ""): string {
  const prefix = alias ? `${alias}.` : "";
  return `(${prefix}external_id LIKE 'ADM-%' OR EXISTS (
    SELECT 1 FROM event_sources manual_src
    WHERE manual_src.id = ${prefix}primary_source_id AND manual_src.slug = 'admin'
  ))`;
}

export function nextScheduledDailySyncUtc(now = new Date()): Date {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 9, 0, 0, 0),
  );
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}
