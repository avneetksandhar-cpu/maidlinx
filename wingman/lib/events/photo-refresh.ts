/**
 * Refresh / heal official photos from already-authorized stored URLs + sync payloads.
 * Never invents AI/stock art. Never writes liv.jpg / e11even.jpg.
 */

import type { PoolClient } from "pg";
import { OFFICIAL_VENUE_PHOTOS, officialVenueAttribution } from "@/lib/events/official-venue-photos";
import { isBannedStockPhotoUrl } from "@/lib/events/sync-policy";
import {
  isAuthorizedTicketmasterImageUrl,
  pickAuthorizedTicketmasterImage,
  type TicketmasterImage,
} from "@/lib/events/ticketmaster-filter";

export type PhotoRefreshSummary = {
  verifiedFromStoredUrl: number;
  verifiedFromRawPayload: number;
  skippedAdminLocked: number;
  bannedCleared: number;
  venuePhotosAttached: number;
  brokenLinks: number;
  duplicateVenues: number;
};

function lockedIncludesImage(locked: unknown): boolean {
  if (!Array.isArray(locked)) return false;
  return locked.some((field) => field === "imageUrl" || field === "imageAttribution");
}

/** Mark authorized Ticketmaster URLs already on the row as usage-verified. */
export async function healStoredOfficialPhotos(client: PoolClient): Promise<PhotoRefreshSummary> {
  const summary: PhotoRefreshSummary = {
    verifiedFromStoredUrl: 0,
    verifiedFromRawPayload: 0,
    skippedAdminLocked: 0,
    bannedCleared: 0,
    venuePhotosAttached: 0,
    brokenLinks: 0,
    duplicateVenues: 0,
  };

  const rows = await client.query<{
    id: string;
    image_url: string | null;
    image_usage_verified: boolean;
    image_attribution: string | null;
    admin_locked_fields: unknown;
    image_review_required: boolean;
  }>(
    `SELECT e.id::text, e.image_url, e.image_usage_verified, e.image_attribution, e.admin_locked_fields,
            COALESCE(e.image_review_required, false) OR COALESCE(v.image_review_required, false) AS image_review_required
     FROM events e
     LEFT JOIN venues v ON v.id = e.venue_id
     WHERE e.merged_into_id IS NULL
       AND e.discovery_status IN ('discovery_ready', 'bookable', 'draft')
       AND e.booking_status <> 'CANCELLED'`,
  );

  for (const row of rows.rows) {
    if (row.image_review_required) {
      // Rights-flagged Andy venues stay untouched — no unauthorized hero writes.
      summary.skippedAdminLocked += 1;
      continue;
    }
    if (lockedIncludesImage(row.admin_locked_fields)) {
      summary.skippedAdminLocked += 1;
      continue;
    }
    const url = row.image_url?.trim() || null;
    if (url && isBannedStockPhotoUrl(url)) {
      await client.query(
        `UPDATE events SET
           image_url = NULL,
           image_usage_verified = false,
           image_attribution = NULL,
           updated_at = now()
         WHERE id = $1::uuid`,
        [row.id],
      );
      summary.bannedCleared += 1;
      continue;
    }
    if (url && isAuthorizedTicketmasterImageUrl(url) && !row.image_usage_verified) {
      await client.query(
        `UPDATE events SET
           image_usage_verified = true,
           image_attribution = COALESCE(NULLIF(image_attribution, ''), 'Ticketmaster'),
           updated_at = now()
         WHERE id = $1::uuid`,
        [row.id],
      );
      summary.verifiedFromStoredUrl += 1;
    }
  }

  // Recover official art from Ticketmaster raw payloads when the row has no verified image.
  const rawRows = await client.query<{
    event_id: string;
    raw_payload: Record<string, unknown>;
    admin_locked_fields: unknown;
    image_usage_verified: boolean;
    image_url: string | null;
    image_review_required: boolean;
  }>(
    `SELECT e.id::text AS event_id, r.raw_payload, e.admin_locked_fields,
            e.image_usage_verified, e.image_url,
            COALESCE(e.image_review_required, false) OR COALESCE(v.image_review_required, false) AS image_review_required
     FROM event_source_records r
     JOIN event_sources s ON s.id = r.source_id
     JOIN events e ON e.id = r.event_id
     LEFT JOIN venues v ON v.id = e.venue_id
     WHERE s.slug = 'ticketmaster'
       AND e.merged_into_id IS NULL
       AND e.booking_status <> 'CANCELLED'
       AND COALESCE(e.image_review_required, false) = false
       AND COALESCE(v.image_review_required, false) = false
       AND (
         e.image_url IS NULL
         OR e.image_usage_verified = false
         OR e.image_url ~* '(liv\\.jpg|e11even\\.jpg)'
       )`,
  );

  for (const row of rawRows.rows) {
    if (row.image_review_required) {
      summary.skippedAdminLocked += 1;
      continue;
    }
    if (lockedIncludesImage(row.admin_locked_fields)) {
      summary.skippedAdminLocked += 1;
      continue;
    }
    if (row.image_usage_verified && row.image_url && !isBannedStockPhotoUrl(row.image_url)) {
      continue;
    }
    const images = Array.isArray(row.raw_payload?.images)
      ? (row.raw_payload.images as TicketmasterImage[])
      : [];
    const picked = pickAuthorizedTicketmasterImage(images);
    if (!("url" in picked) || !picked.url) continue;
    await client.query(
      `UPDATE events SET
         image_url = $2,
         image_usage_verified = true,
         image_attribution = $3,
         updated_at = now()
       WHERE id = $1::uuid`,
      [row.event_id, picked.url, picked.attribution],
    );
    summary.verifiedFromRawPayload += 1;
  }

  const shared = await flagSharedArtwork(client);
  summary.duplicateVenues = shared.sharedTour;
  summary.venuePhotosAttached = await attachOfficialVenuePhotos(client);
  summary.brokenLinks = await flagBrokenOfficialImages(client);
  return summary;
}

const SHARED_ART_NOTE = "Ticketmaster shared artwork — review";
const SHARED_TOUR_NOTE = "shared tour artwork, review";

/** Keep official art in place. Flag shared category art and duplicate tour posters for review. */
export async function flagSharedArtwork(client: PoolClient): Promise<{ sharedCategory: number; sharedTour: number }> {
  const sharedCategory = await client.query(
    `UPDATE events e
     SET image_review_required = true,
         image_url = NULL,
         image_usage_verified = false,
         image_attribution = $1,
         updated_at = now()
     WHERE e.merged_into_id IS NULL
       AND e.booking_status <> 'CANCELLED'
       AND (e.image_url IS NULL OR e.image_url LIKE '%/dam/c/%')
       AND EXISTS (
         SELECT 1
         FROM event_source_records r
         JOIN event_sources s ON s.id = r.source_id
         WHERE r.event_id = e.id
           AND s.slug = 'ticketmaster'
           AND jsonb_typeof(r.raw_payload->'images') = 'array'
           AND jsonb_array_length(r.raw_payload->'images') > 0
           AND NOT EXISTS (
             SELECT 1
             FROM jsonb_array_elements(r.raw_payload->'images') img
             WHERE COALESCE(img->>'url', '') LIKE '%/dam/a/%'
               AND COALESCE(img->>'url', '') NOT LIKE '%/dam/c/%'
           )
       )`,
    [SHARED_ART_NOTE],
  );

  const sharedTour = await client.query(
    `WITH dups AS (
       SELECT e.image_url
       FROM events e
       WHERE e.image_usage_verified = true
         AND e.image_url IS NOT NULL
         AND btrim(e.image_url) <> ''
         AND e.image_url NOT LIKE '%/dam/c/%'
         AND e.merged_into_id IS NULL
         AND COALESCE(e.image_attribution, '') NOT ILIKE 'Official venue photograph%'
       GROUP BY e.image_url
       HAVING count(*) > 1
     )
     UPDATE events e
     SET image_attribution = CASE
           WHEN COALESCE(e.image_attribution, '') ILIKE $1::text THEN e.image_attribution
           ELSE trim(both FROM concat_ws(' ', NULLIF(e.image_attribution, ''), '—', $2::text))
         END,
         updated_at = now()
     FROM dups
     WHERE e.image_url = dups.image_url
       AND e.merged_into_id IS NULL`,
    [`%${SHARED_TOUR_NOTE}%`, SHARED_TOUR_NOTE],
  );

  return { sharedCategory: sharedCategory.rowCount ?? 0, sharedTour: sharedTour.rowCount ?? 0 };
}

const BROKEN_LINK_NOTE = "broken image link — review";

/** Fill directory events that have no image with that venue's checked official photograph. */
export async function attachOfficialVenuePhotos(client: PoolClient): Promise<number> {
  let attached = 0;
  for (const photo of OFFICIAL_VENUE_PHOTOS) {
    const result = await client.query(
      `UPDATE events e
       SET            image_url = $1,
           image_usage_verified = true,
           image_review_required = false,
           image_attribution = $2,
           updated_at = now()
       FROM venues v
       WHERE e.venue_id = v.id
         AND e.merged_into_id IS NULL
         AND e.hidden_at IS NULL
         AND e.booking_status <> 'CANCELLED'
         AND EXISTS (
           SELECT 1 FROM event_sources s
           WHERE s.id = e.primary_source_id AND s.slug = 'approved_venues'
         )
         AND (
           ($3::text IS NOT NULL AND v.andy_key = $3::text)
           OR lower(v.name) = lower($4::text)
         )
         AND (
           e.image_url IS NULL
           OR btrim(e.image_url) = ''
           OR e.image_url ~* '(liv\\.jpg|e11even\\.jpg)'
         )`,
      [photo.url, officialVenueAttribution(photo), photo.andyKey, photo.venueName],
    );
    attached += result.rowCount ?? 0;
  }
  return attached;
}

/** Flag a confirmed 404/410. A timeout or a refused HEAD does not clear the photo. */
export async function flagBrokenOfficialImages(
  client: PoolClient,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const rows = await client.query<{ id: string; image_url: string }>(
    `SELECT e.id::text, e.image_url
     FROM events e
     WHERE e.image_usage_verified = true
       AND e.image_url IS NOT NULL
       AND btrim(e.image_url) <> ''
       AND e.image_url ~* '^https?://'
       AND COALESCE(e.image_review_required, false) = false
       AND e.merged_into_id IS NULL
       AND e.hidden_at IS NULL
       AND e.discovery_status IN ('discovery_ready', 'bookable')
     LIMIT 80`,
  );
  const broken: string[] = [];
  for (const row of rows.rows) {
    if (await imageLinkMissing(row.image_url, fetchImpl)) broken.push(row.id);
  }
  if (broken.length === 0) return 0;
  await client.query(
    `UPDATE events
     SET image_review_required = true,
         image_attribution = CASE
           WHEN COALESCE(image_attribution, '') ILIKE $2::text THEN image_attribution
           ELSE trim(both FROM concat_ws(' ', NULLIF(image_attribution, ''), '—', $3::text))
         END,
         updated_at = now()
     WHERE id = ANY($1::uuid[])`,
    [broken, `%${BROKEN_LINK_NOTE}%`, BROKEN_LINK_NOTE],
  );
  return broken.length;
}

async function imageLinkMissing(url: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const head = await fetchImpl(url, { method: "HEAD", signal: AbortSignal.timeout(4000) });
    if (head.status === 404 || head.status === 410) return true;
    if (head.ok) {
      const type = head.headers.get("content-type") ?? "";
      if (type && !type.toLowerCase().startsWith("image/") && !type.toLowerCase().includes("octet-stream")) {
        return true;
      }
      return false;
    }
    const get = await fetchImpl(url, {
      method: "GET",
      headers: { Range: "bytes=0-32" },
      signal: AbortSignal.timeout(4000),
    });
    return get.status === 404 || get.status === 410;
  } catch {
    return false;
  }
}
