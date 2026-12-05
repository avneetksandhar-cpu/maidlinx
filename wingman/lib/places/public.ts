import { publicListingName } from "@/lib/events/public-name";
import { getSql } from "@/lib/neon";
import { listingPhoto } from "@/lib/photos/listing";
import { CUSTOMER_CATALOG_PLACE_CATEGORIES, PLACE_DISCLAIMER, type PlaceCategory } from "@/lib/places/catalog";

export type PublicPlace = {
  id: string;
  name: string;
  slug: string;
  category: PlaceCategory;
  neighborhood: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  officialUrl: string | null;
  heroImage: string | null;
  imageAttribution: string | null;
  description: string | null;
  dressCode: string | null;
  ageRequirement: string | null;
  contentStatus: "VERIFIED" | "NEEDS_REVIEW";
  lastCheckedAt: string | null;
  disclaimer: string;
};

function text(value: unknown): string | null {
  const clean = String(value ?? "").trim();
  return clean || null;
}

export function mapPublicPlace(row: Record<string, unknown>): PublicPlace {
  const verified = String(row.content_status) === "VERIFIED";
  // Prefer IMAGE_REVIEW_REQUIRED over showing an uncleared hero.
  const storedHero = Boolean(row.image_review_required) ? null : text(row.hero_photo_url);
  const cardPhoto = text(row.card_photo_url) || storedHero;
  const licensed = listingPhoto({
    id: String(row.id),
    venue: String(row.name),
    eventImage: cardPhoto,
    venuePhoto: cardPhoto,
  });
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    category: String(row.place_category) as PlaceCategory,
    neighborhood: text(row.neighborhood),
    address: verified ? text(row.address) : null,
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    officialUrl: text(row.official_url),
    heroImage: licensed.src,
    imageAttribution: licensed.credit,
    description: verified ? text(row.description) : null,
    dressCode: verified ? text(row.dress_code) : null,
    ageRequirement: verified ? text(row.age_requirement) : null,
    contentStatus: verified ? "VERIFIED" : "NEEDS_REVIEW",
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
    disclaimer: PLACE_DISCLAIMER,
  };
}

export async function listPublicPlaces(): Promise<PublicPlace[]> {
  const rows = (await getSql()`
    SELECT id, name, slug, place_category, neighborhood, address, latitude, longitude,
           official_url, hero_photo_url, image_attribution, description, dress_code,
           age_requirement, content_status, last_checked_at,
           COALESCE(image_review_required, false) AS image_review_required,
           COALESCE(
             CASE
               WHEN COALESCE(image_review_required, false) = false
                 AND hero_photo_url IS NOT NULL AND btrim(hero_photo_url) <> ''
                 AND hero_photo_url !~* '^data:'
               THEN hero_photo_url
             END,
             (
               SELECT e.image_url FROM events e
               WHERE e.venue_id = venues.id
                 AND e.image_usage_verified = true
                 AND COALESCE(e.image_review_required, false) = false
                 AND e.image_url IS NOT NULL AND btrim(e.image_url) <> ''
                 AND e.image_url !~* '^data:'
                 AND COALESCE(e.is_test_fixture, false) = false
                 AND e.hidden_at IS NULL
               ORDER BY e.starts_at DESC NULLS LAST
               LIMIT 1
             )
           ) AS card_photo_url
    FROM venues
    WHERE directory_active = true
      AND archived_at IS NULL
      AND place_category = ANY(${CUSTOMER_CATALOG_PLACE_CATEGORIES})
      AND slug IS NOT NULL
      AND content_status IN ('VERIFIED', 'NEEDS_REVIEW')
    ORDER BY name ASC
  `) as Array<Record<string, unknown>>;
  return rows.map(mapPublicPlace);
}

export type PlaceNight = {
  id: string;
  name: string;
  date: string;
  time: string;
};

export async function listPlaceNights(venueId: string): Promise<PlaceNight[]> {
  // Must match the visibility rules of GET /api/events/[id] exactly, otherwise a
  // place links to an experience that 404s ("We couldn't find this experience").
  const rows = (await getSql()`
    SELECT id::text AS id, name, local_date::text AS local_date, local_time_text
    FROM events
    WHERE venue_id = ${venueId}::uuid
      AND discovery_status IN ('discovery_ready', 'bookable')
      AND import_status = 'approved'
      AND stale = false
      AND merged_into_id IS NULL
      AND hidden_at IS NULL
      AND COALESCE(is_test_fixture, false) = false
      AND starts_at >= now() - interval '12 hours'
    ORDER BY starts_at ASC
    LIMIT 4
  `) as Array<{ id: string; name: string; local_date: string; local_time_text: string }>;
  return rows.map((row) => ({
    id: row.id,
    name: publicListingName(row.name),
    date: String(row.local_date).slice(0, 10),
    time: String(row.local_time_text ?? ""),
  }));
}

export async function getPublicPlace(slug: string): Promise<PublicPlace | null> {
  const rows = (await getSql()`
    SELECT id, name, slug, place_category, neighborhood, address, latitude, longitude,
           official_url, hero_photo_url, image_attribution, description, dress_code,
           age_requirement, content_status, last_checked_at,
           COALESCE(image_review_required, false) AS image_review_required,
           COALESCE(
             CASE
               WHEN COALESCE(image_review_required, false) = false
                 AND hero_photo_url IS NOT NULL AND btrim(hero_photo_url) <> ''
                 AND hero_photo_url !~* '^data:'
               THEN hero_photo_url
             END,
             (
               SELECT e.image_url FROM events e
               WHERE e.venue_id = venues.id
                 AND e.image_usage_verified = true
                 AND COALESCE(e.image_review_required, false) = false
                 AND e.image_url IS NOT NULL AND btrim(e.image_url) <> ''
                 AND e.image_url !~* '^data:'
                 AND COALESCE(e.is_test_fixture, false) = false
                 AND e.hidden_at IS NULL
               ORDER BY e.starts_at DESC NULLS LAST
               LIMIT 1
             )
           ) AS card_photo_url
    FROM venues
    WHERE directory_active = true
      AND archived_at IS NULL
      AND place_category = ANY(${CUSTOMER_CATALOG_PLACE_CATEGORIES})
      AND slug = ${slug}
      AND content_status IN ('VERIFIED', 'NEEDS_REVIEW')
    LIMIT 1
  `) as Array<Record<string, unknown>>;
  return rows[0] ? mapPublicPlace(rows[0]) : null;
}
