import { getCatalogPriceMap } from "@/lib/catalog/service";
import { filterAndSortEvents } from "@/lib/events/filters";
import { toIsoDate } from "@/lib/events/timezone";
import type { CanonicalEvent, PublicEventFilters } from "@/lib/events/types";
import { eventShowsBookWithWingman } from "@/lib/marketplace/offers";
import { mapPublicEvent, type PublicEvent } from "@/lib/marketplace/queries";
import { listPublicEvents } from "@/lib/marketplace/service";

export function mapEventRow(row: Record<string, unknown>, catalogPrices: Record<string, number> = {}): PublicEvent {
  return mapPublicEvent(
    row,
    eventShowsBookWithWingman({
      discoveryStatus: String(row.discovery_status),
      hasBookableOffer: Boolean(row.has_bookable_offer),
      bookingStatus: String(row.booking_status ?? "DISCOVERY_ONLY"),
    }),
    catalogPrices,
  );
}

export function rowToCanonical(row: Record<string, unknown>): CanonicalEvent {
  return {
    id: String(row.id),
    externalId: String(row.external_id),
    name: String(row.name),
    performer: row.performer ? String(row.performer) : null,
    venueName: String(row.venue_name ?? ""),
    venueId: row.venue_id ? String(row.venue_id) : null,
    neighborhood: String(row.neighborhood ?? row.area ?? ""),
    area: String(row.area ?? ""),
    localDate: toIsoDate(row.local_date),
    localTimeText: String(row.local_time_text),
    startsAt: new Date(String(row.starts_at)),
    endsAt: row.ends_at ? new Date(String(row.ends_at)) : null,
    timezone: String(row.timezone ?? "America/New_York"),
    category: String(row.category),
    musicGenre: row.music_genre ? String(row.music_genre) : null,
    eventType: row.event_type ? String(row.event_type) : null,
    ageRequirement: String(row.age_requirement),
    officialSourceUrl: String(row.official_source_url),
    priceMinCents: row.price_min_cents == null ? null : Number(row.price_min_cents),
    priceMaxCents: row.price_max_cents == null ? null : Number(row.price_max_cents),
    priceText: row.price_text ? String(row.price_text) : null,
    imageUrl: Boolean(row.image_usage_verified) && row.image_url ? String(row.image_url) : null,
    imageUsageVerified: Boolean(row.image_usage_verified),
    imageAttribution:
      Boolean(row.image_usage_verified) && row.image_attribution
        ? String(row.image_attribution)
        : null,
    bookingStatus: (row.booking_status as CanonicalEvent["bookingStatus"]) ?? "DISCOVERY_ONLY",
    discoveryStatus: String(row.discovery_status),
    importStatus: (row.import_status as CanonicalEvent["importStatus"]) ?? "approved",
    mergeKey: String(row.merge_key ?? ""),
    lastSyncedAt: row.last_synced_at ? new Date(String(row.last_synced_at)) : null,
    lastSeenAt: row.last_seen_at ? new Date(String(row.last_seen_at)) : null,
    missedSyncCount: Number(row.missed_sync_count ?? 0),
    stale: Boolean(row.stale),
    hiddenAt: row.hidden_at ? new Date(String(row.hidden_at)) : null,
    adminLockedFields: Array.isArray(row.admin_locked_fields) ? (row.admin_locked_fields as string[]) : [],
    mergedIntoId: row.merged_into_id ? String(row.merged_into_id) : null,
    primarySourceSlug: row.source_slug ? (String(row.source_slug) as CanonicalEvent["primarySourceSlug"]) : null,
    sourceVerifiedAt: row.source_verified_at ? new Date(String(row.source_verified_at)) : null,
    featured: Boolean(row.featured),
    featureRank: row.feature_rank == null ? null : Number(row.feature_rank),
    demandLabel: row.demand_label ? String(row.demand_label) : null,
    demandSource: row.demand_source ? String(row.demand_source) : null,
  };
}

/**
 * One feed for Discover SSR (/discover) and the client refresh (/api/events).
 * Both MUST use the same filter, ranking, and price map. When SSR used a different
 * order than the API, the post-hydration refresh reshuffled every card (and its
 * photo) while the user was already scrolling.
 */
export async function loadDiscoverFeed(
  filters: PublicEventFilters = { when: "all", sort: "relevance" },
): Promise<PublicEvent[]> {
  const rows = await listPublicEvents();
  const visible = filterAndSortEvents(rows.map(rowToCanonical), filters);
  const order = new Map(visible.map((item, index) => [item.id, index]));
  const catalogPrices = await getCatalogPriceMap().catch(() => ({}) as Record<string, number>);
  return rows
    .filter((row) => order.has(String(row.id)))
    .map((row) => mapEventRow(row, catalogPrices))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export async function loadMappedPublicEvents(): Promise<PublicEvent[]> {
  return loadDiscoverFeed();
}
