import {
  gallerySlotOf,
  legacyPlaceCategoryFor,
  normalizeGallery,
  normalizeOperatingHours,
  normalizePlaceCategories,
  VENUE_GALLERY_MAX,
  venueLifecycleColumns,
  type OperatingHours,
} from "@/lib/admin/venue-categories";
import { NIGHTLIFE_VENUES } from "@/lib/events/nightlife";
import { getSql } from "@/lib/neon";
import { photoGeneration, shouldCommitPhoto } from "@/lib/storage/photo-generation";
import { slugifyVenueName } from "@/lib/venues/types";

/** Marker stored in venues.admin_flags for venues created from the operator desk (not the Miami 30 seed). */
export const ADMIN_CREATED_FLAG = "ADMIN_CREATED";

/**
 * Directory list: Miami 30 / canonical rooms, priority venues, and anything created in the admin desk.
 * Archived venues are excluded unless `includeArchived` is set (they keep `archived_at` so the UI can flag them).
 */
export async function listDirectoryVenues(options: { includeArchived?: boolean } = {}) {
  const sql = getSql();
  const includeArchived = options.includeArchived === true;
  return (await sql`
    SELECT id, name, area, neighborhood, city, priority, directory_active, canonical_key, andy_key,
      hero_photo_url, official_url, address, instagram, description, contact_name, phone, business_email,
      place_category, place_categories, operating_hours, hours_text, music, logo_url, gallery, archived_at,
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
    WHERE (
        canonical_key IS NOT NULL
        OR andy_key IS NOT NULL
        OR priority = true
        OR admin_flags @> '["ADMIN_CREATED"]'::jsonb
      )
      AND (${includeArchived}::boolean OR archived_at IS NULL)
    ORDER BY (archived_at IS NOT NULL), priority DESC, name
  `) as Array<Record<string, unknown>>;
}

export type SaveDirectoryVenueInput = {
  id?: string | null;
  name: string;
  neighborhood: string;
  /** undefined keeps the stored value on edit (new venues default to false). */
  priority?: boolean;
  /** undefined keeps the stored value on edit (new venues default to active). */
  active?: boolean;
  /** For the optional fields below: undefined = leave unchanged, "" / [] = clear. */
  city?: string | null;
  officialUrl?: string | null;
  address?: string | null;
  instagram?: string | null;
  description?: string | null;
  contactName?: string | null;
  phone?: string | null;
  businessEmail?: string | null;
  hoursText?: string | null;
  music?: string | null;
  placeCategories?: string[] | null;
  operatingHours?: OperatingHours | Record<string, unknown> | null;
  logoUrl?: string | null;
  gallery?: string[] | null;
};

function assetUrl(value: string | null | undefined, label: string): { set: boolean; value: string | null } {
  if (value === undefined) return { set: false, value: null };
  const url = value?.trim() ?? "";
  if (!url) return { set: true, value: null };
  if (!/^https?:\/\//i.test(url) && !url.startsWith("/photos/")) {
    throw new Error(`${label} must be http(s) or a /photos/ path.`);
  }
  return { set: true, value: url.slice(0, 500) };
}

export async function saveDirectoryVenue(input: SaveDirectoryVenueInput) {
  const name = input.name.trim().slice(0, 80);
  const neighborhood = input.neighborhood.trim().slice(0, 80);
  if (name.length < 2) throw new Error("Enter a venue name.");
  if (neighborhood.length < 2) throw new Error("Enter a neighborhood.");
  const known = NIGHTLIFE_VENUES.find((venue) => venue.name.toLowerCase() === name.toLowerCase());
  const key = known?.key ?? null;
  const optional = (value: string | null | undefined, max: number) =>
    value === undefined ? { set: false, value: null as string | null } : { set: true, value: value?.trim().slice(0, max) || null };
  const urlField = optional(input.officialUrl, 200);
  if (urlField.value && !/^https?:\/\//i.test(urlField.value)) {
    throw new Error("Website must start with http:// or https://.");
  }
  const emailField = optional(input.businessEmail, 120);
  if (emailField.value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailField.value)) {
    throw new Error("Enter a valid contact email.");
  }
  const address = optional(input.address, 200);
  const instagram = optional(input.instagram?.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/$/, ""), 60);
  const description = optional(input.description, 1000);
  const contactName = optional(input.contactName, 80);
  const phone = optional(input.phone, 40);
  const city = optional(input.city, 80);
  const hoursText = optional(input.hoursText, 200);
  const music = optional(input.music, 200);
  const url = urlField.value;
  const logo = assetUrl(input.logoUrl, "Logo URL");

  const categoriesSet = input.placeCategories !== undefined && input.placeCategories !== null;
  const categories = normalizePlaceCategories(input.placeCategories ?? []);
  // Legacy single column follows the first selected category; no selection leaves it untouched.
  const legacyCategory = categoriesSet ? legacyPlaceCategoryFor(categories) : null;
  const createCategories = categories.length > 0 ? categories : ["nightlife"];
  const createLegacy = legacyCategory ?? "nightlife";

  const hoursSet = input.operatingHours !== undefined && input.operatingHours !== null;
  const hoursJson = JSON.stringify(normalizeOperatingHours(input.operatingHours ?? {}));

  const gallerySet = input.gallery !== undefined && input.gallery !== null;
  const galleryJson = JSON.stringify(normalizeGallery(input.gallery ?? []));

  const sql = getSql();
  if (input.id) {
    // NEVER touches canonical_key / andy_key / slug: Miami 30 identity is immutable from this desk.
    await sql`
      UPDATE venues
      SET name = ${name},
          neighborhood = ${neighborhood},
          area = ${neighborhood},
          priority = COALESCE(${input.priority ?? null}::boolean, priority),
          directory_active = CASE WHEN archived_at IS NOT NULL THEN false WHEN ${input.active ?? null}::boolean IS NULL THEN directory_active ELSE ${input.active ?? null}::boolean END,
          city = CASE WHEN ${city.set}::boolean THEN COALESCE(${city.value}::text, city) ELSE city END,
          official_url = CASE WHEN ${urlField.set}::boolean THEN ${url}::text ELSE official_url END,
          address = CASE WHEN ${address.set}::boolean THEN ${address.value}::text ELSE address END,
          instagram = CASE WHEN ${instagram.set}::boolean THEN ${instagram.value}::text ELSE instagram END,
          description = CASE WHEN ${description.set}::boolean THEN ${description.value}::text ELSE description END,
          contact_name = CASE WHEN ${contactName.set}::boolean THEN ${contactName.value}::text ELSE contact_name END,
          phone = CASE WHEN ${phone.set}::boolean THEN ${phone.value}::text ELSE phone END,
          business_email = CASE WHEN ${emailField.set}::boolean THEN ${emailField.value}::text ELSE business_email END,
          hours_text = CASE WHEN ${hoursText.set}::boolean THEN ${hoursText.value}::text ELSE hours_text END,
          music = CASE WHEN ${music.set}::boolean THEN ${music.value}::text ELSE music END,
          place_categories = CASE WHEN ${categoriesSet}::boolean THEN ${categories}::text[] ELSE place_categories END,
          place_category = COALESCE(${legacyCategory}::text, place_category),
          operating_hours = CASE WHEN ${hoursSet}::boolean THEN ${hoursJson}::jsonb ELSE operating_hours END,
          logo_url = CASE WHEN ${logo.set}::boolean THEN ${logo.value}::text ELSE logo_url END,
          gallery = CASE WHEN ${gallerySet}::boolean THEN ${galleryJson}::jsonb ELSE gallery END,
          updated_at = now()
      WHERE id = ${input.id}::uuid
    `;
    return input.id;
  }

  const existing = (await sql`
    SELECT id::text AS id FROM venues
    WHERE lower(btrim(name)) = lower(btrim(${name}::text))
      AND archived_at IS NULL
    LIMIT 1
  `) as Array<{ id: string }>;
  if (existing[0]?.id) return existing[0].id;

  // Unique slug so the venue can appear on public Places once active (slug + place_category required there).
  const baseSlug = slugifyVenueName(name) || "venue";
  const slugRows = (await sql`SELECT 1 FROM venues WHERE slug = ${baseSlug} LIMIT 1`) as unknown[];
  const slug = slugRows.length === 0 ? baseSlug : `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

  const rows = (await sql`
    INSERT INTO venues (name, area, city, neighborhood, priority, directory_active, canonical_key, slug, official_url,
      address, instagram, description, contact_name, phone, business_email, hours_text, music,
      place_categories, place_category, operating_hours, logo_url, gallery, admin_flags)
    VALUES (${name}, ${neighborhood}, ${city.value ?? "Miami"}, ${neighborhood}, ${input.priority ?? false}, ${input.active ?? true}, ${key}, ${slug}, ${url},
      ${address.value}, ${instagram.value}, ${description.value}, ${contactName.value}, ${phone.value}, ${emailField.value},
      ${hoursText.value}, ${music.value},
      ${createCategories}::text[], ${createLegacy}::text, ${hoursJson}::jsonb, ${logo.value}, ${galleryJson}::jsonb,
      ${JSON.stringify([ADMIN_CREATED_FLAG])}::jsonb)
    RETURNING id
  `) as Array<{ id: string }>;
  return rows[0]?.id ?? null;
}

/**
 * Soft delete: hides from directory/Discover/Places and closes checkout, but keeps the row so
 * booking_requests / payments that reference the venue (via events) remain intact.
 */
export async function archiveDirectoryVenue(id: string) {
  const cols = venueLifecycleColumns("archive");
  await getSql()`
    UPDATE venues
    SET archived_at = COALESCE(archived_at, now()),
        directory_active = ${cols.directoryActive},
        updated_at = now()
    WHERE id = ${id}::uuid
  `;
}

/** Bring an archived venue back as Inactive (operator then activates deliberately). */
export async function restoreDirectoryVenue(id: string) {
  const cols = venueLifecycleColumns("restore");
  await getSql()`
    UPDATE venues
    SET archived_at = NULL, directory_active = ${cols.directoryActive}, updated_at = now()
    WHERE id = ${id}::uuid
  `;
}

/** Activate / deactivate only (does not archive). Archived venues must be restored first. */
export async function setDirectoryVenueActive(id: string, active: boolean) {
  await getSql()`
    UPDATE venues
    SET directory_active = ${active}, updated_at = now()
    WHERE id = ${id}::uuid AND archived_at IS NULL
  `;
}

export async function getDirectoryVenue(id: string) {
  const rows = (await getSql()`
    SELECT id, hero_photo_url, logo_url, gallery, archived_at FROM venues WHERE id = ${id}::uuid
  `) as Array<Record<string, unknown>>;
  return rows[0] ?? null;
}

export async function setVenuePhoto(id: string, photoUrl: string | null) {
  const reviewRequired = !photoUrl;
  await getSql()`
    UPDATE venues
    SET hero_photo_url = ${photoUrl}::text,
        image_review_required = ${reviewRequired}::boolean,
        updated_at = now()
    WHERE id = ${id}::uuid
  `;
}

/**
 * Point the venue at a photo only when this upload is the latest success.
 * Parameters are cast so Postgres does not reject an untyped $2.
 * Returns false when a newer upload already won. The previous photo stays.
 */
export async function commitVenuePhoto(id: string, photoUrl: string, seq: string | null): Promise<boolean> {
  const generation = seq ?? (photoGeneration(photoUrl)?.toString() ?? null);
  if (generation != null && !shouldCommitPhoto(null, generation)) return false;
  const rows = (await getSql()`
    UPDATE venues
    SET hero_photo_url = ${photoUrl}::text,
        image_review_required = false,
        updated_at = now()
    WHERE id = ${id}::uuid
      AND (
        (${generation}::bigint IS NULL AND substring(COALESCE(hero_photo_url, '') from '/([0-9]{10,16})\\.') IS NULL)
        OR (
          ${generation}::bigint IS NOT NULL
          AND (
            substring(COALESCE(hero_photo_url, '') from '/([0-9]{10,16})\\.') IS NULL
            OR substring(hero_photo_url from '/([0-9]{10,16})\\.')::bigint <= ${generation}::bigint
          )
        )
      )
    RETURNING id::text AS id
  `) as Array<{ id: string }>;
  return Boolean(rows[0]?.id);
}

export async function clearVenuePhoto(id: string) {
  await setVenuePhoto(id, null);
}

export async function setVenueLogo(id: string, logoUrl: string | null) {
  await getSql()`
    UPDATE venues SET logo_url = ${logoUrl}::text, updated_at = now() WHERE id = ${id}::uuid
  `;
}

/** Replace the whole gallery list (jsonb array of URLs, capped). */
export async function setVenueGallery(id: string, gallery: string[]) {
  const json = JSON.stringify(normalizeGallery(gallery));
  await getSql()`
    UPDATE venues SET gallery = ${json}::jsonb, updated_at = now() WHERE id = ${id}::uuid
  `;
}

/**
 * Add a gallery URL. When `slot` matches an existing storage slot the entry is replaced in place,
 * otherwise the URL is appended. Returns the new list.
 */
export async function putVenueGalleryItem(id: string, url: string, slot?: number): Promise<string[]> {
  const venue = await getDirectoryVenue(id);
  if (!venue) throw new Error("Venue not found.");
  const current = normalizeGallery(venue.gallery);
  const next = [...current];
  const existing = slot === undefined ? -1 : next.findIndex((item) => gallerySlotOf(item) === slot);
  if (existing >= 0) next[existing] = url;
  else next.push(url);
  if (next.length > VENUE_GALLERY_MAX) throw new Error(`Gallery holds up to ${VENUE_GALLERY_MAX} photos.`);
  const normalized = normalizeGallery(next);
  await setVenueGallery(id, normalized);
  return normalized;
}

/** Remove one gallery item by index; returns the removed URL (if any) and the new list. */
export async function removeVenueGalleryItem(id: string, index: number): Promise<{ removed: string | null; gallery: string[] }> {
  const venue = await getDirectoryVenue(id);
  if (!venue) throw new Error("Venue not found.");
  const current = normalizeGallery(venue.gallery);
  if (!Number.isInteger(index) || index < 0 || index >= current.length) {
    return { removed: null, gallery: current };
  }
  const removed = current[index];
  const next = current.filter((_, i) => i !== index);
  await setVenueGallery(id, next);
  return { removed, gallery: next };
}
