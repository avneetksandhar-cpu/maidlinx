import { experienceSlugForNight } from "@/lib/catalog/match-experience";
import { fillMissingVenueCoordinates } from "@/lib/map/geocode";
import { getSql } from "@/lib/neon";
import { isMiamiPlace, toMapPin, toVenueMapPin, type MapExperienceInput, type MapPin, type MapVenueInput } from "@/lib/map/pins";
import { customerListingImage, dashboardVenuePhoto } from "@/lib/photos/listing";
import { CUSTOMER_CATALOG_PLACE_CATEGORIES } from "@/lib/places/catalog";

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  const clean = String(value ?? "").trim();
  return clean || null;
}

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function mapPinImage(row: Row): string | null {
  const venueId = text(row.venue_id);
  return customerListingImage({
    title: text(row.name),
    venue: text(row.venue_name),
    eventImage: text(row.image_url),
    eventCredit: text(row.image_attribution),
    venuePhoto: text(row.hero_photo_url) ?? text(row.venue_photo_src),
    venueId,
  })?.src ?? null;
}

const HERO_SQL = `
  CASE
    WHEN COALESCE(v.image_review_required, false) = false
      AND v.hero_photo_url IS NOT NULL
      AND btrim(v.hero_photo_url) <> ''
      AND v.hero_photo_url !~* '^data:'
      AND v.hero_photo_url !~* '(liv\\.jpg|e11even\\.jpg)'
    THEN v.hero_photo_url
    ELSE NULL
  END
`;

function missingMapColumn(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /location_verified|included_copy|42703/i.test(message);
}

const PUBLIC_FILTER = `
  FROM events e
  JOIN venues v ON v.id = e.venue_id
  WHERE e.discovery_status IN ('discovery_ready', 'bookable')
    AND COALESCE(e.is_test_fixture, false) = false
    AND e.import_status = 'approved'
    AND e.stale = false
    AND e.hidden_at IS NULL
    AND e.merged_into_id IS NULL
    AND e.booking_status <> 'CANCELLED'
    AND COALESCE(e.ends_at, e.starts_at) + interval '6 hours' > now()
    AND v.archived_at IS NULL
    AND v.place_category IN (${CUSTOMER_CATALOG_PLACE_CATEGORIES.map((category) => `'${category}'`).join(", ")})
`;

function selectList(verifiedColumn: boolean, publicOnly: boolean) {
  const verified = verifiedColumn
    ? "e.included_copy, e.capacity, e.booking_cutoff_at, e.age_requirement"
    : "NULL::text AS included_copy, NULL::int AS capacity, NULL::timestamptz AS booking_cutoff_at, NULL::text AS age_requirement";
  const where = publicOnly
    ? PUBLIC_FILTER
    : `
      FROM events e
      JOIN venues v ON v.id = e.venue_id
      WHERE COALESCE(e.is_test_fixture, false) = false
    `;
  const order = publicOnly ? "ORDER BY e.starts_at ASC" : "ORDER BY e.starts_at DESC NULLS LAST LIMIT 150";
  return `
    SELECT e.id::text AS id, e.name, e.performer, e.venue_id::text AS venue_id, e.category, e.event_type,
           e.discovery_status, e.import_status, e.booking_status, e.reservation_status,
           e.stale, e.merged_into_id, e.hidden_at, e.starts_at, e.price_text, e.price_min_cents,
           e.address AS event_address, e.latitude AS event_latitude, e.longitude AS event_longitude,
           e.experience_price_cents,
           ${verified},
           v.name AS venue_name, v.content_status, v.content_source, v.place_category,
           v.address AS venue_address, v.neighborhood AS venue_neighborhood, v.city AS venue_city,
           v.latitude AS venue_latitude, v.longitude AS venue_longitude,
           v.directory_active, v.archived_at, v.slug AS venue_slug,
           ${HERO_SQL} AS hero_photo_url,
           (
             SELECT vp.src FROM venue_photos vp
             WHERE vp.venue_id = v.id
             ORDER BY vp.sort_order ASC, vp.created_at ASC
             LIMIT 1
           ) AS venue_photo_src,
           CASE WHEN e.image_usage_verified AND e.image_url IS NOT NULL THEN e.image_url ELSE NULL END AS image_url,
           CASE WHEN e.image_usage_verified THEN e.image_attribution ELSE NULL END AS image_attribution
    ${where}
    ${order}
  `;
}

async function rows(publicOnly: boolean): Promise<{ rows: Row[]; migrationRequired: boolean }> {
  const sql = getSql();
  try {
    const result = (await sql.query(selectList(true, publicOnly))) as Row[];
    return { rows: result, migrationRequired: false };
  } catch (error) {
    if (!missingMapColumn(error)) throw error;
    const result = (await sql.query(selectList(false, publicOnly))) as Row[];
    return { rows: result, migrationRequired: true };
  }
}

function venueIsPublic(row: Row): boolean {
  const place = text(row.place_category);
  const archived = row.archived_at != null && String(row.archived_at).trim() !== "";
  const directoryActive = row.directory_active !== false && row.directory_active !== "false";
  const inCatalog = !!place && (CUSTOMER_CATALOG_PLACE_CATEGORIES as readonly string[]).includes(place);
  return !archived && directoryActive && inCatalog && isMiamiPlace(text(row.venue_city) ?? text(row.city));
}

export function rowToMapInput(row: Row): MapExperienceInput {
  const contentStatus = text(row.content_status);
  const locationVerified = row.location_verified === true;
  const discovery = text(row.discovery_status);
  const published =
    (discovery === "discovery_ready" || discovery === "bookable") &&
    (text(row.import_status) ?? "approved") === "approved" &&
    row.hidden_at == null &&
    row.stale !== true &&
    row.merged_into_id == null;
  const directoryCandidate =
    !published && text(row.content_source) === "directory_candidate" && contentStatus !== "VERIFIED" && !locationVerified;
  return {
    id: String(row.id),
    venueId: text(row.venue_id),
    name: text(row.name) ?? "",
    performer: text(row.performer),
    venueName: text(row.venue_name) ?? "",
    category: text(row.category),
    eventType: text(row.event_type),
    placeCategory: text(row.place_category),
    draft: text(row.import_status) !== "approved" || row.hidden_at != null,
    discoveryCandidate: directoryCandidate,
    testFixture: false,
    hidden: row.hidden_at != null,
    stale: row.stale === true,
    merged: row.merged_into_id != null,
    discoveryStatus: text(row.discovery_status),
    importStatus: text(row.import_status),
    bookingStatus: text(row.booking_status),
    reservationStatus: text(row.reservation_status),
    contentStatus,
    contentSource: text(row.content_source),
    venueAddress: text(row.venue_address),
    venueNeighborhood: text(row.venue_neighborhood) ?? text(row.neighborhood),
    venueLatitude: num(row.venue_latitude),
    venueLongitude: num(row.venue_longitude),
    venuePublic: venueIsPublic(row),
    ageRequirement: text(row.age_requirement),
    eventAddress: text(row.event_address),
    eventLatitude: num(row.event_latitude),
    eventLongitude: num(row.event_longitude),
    locationVerified,
    priceText: text(row.price_text),
    priceMinCents: num(row.price_min_cents),
    experiencePriceCents: num(row.experience_price_cents),
    imageUrl: mapPinImage(row),
    includedCopy: text(row.included_copy),
    startsAt: row.starts_at ? new Date(String(row.starts_at)).toISOString() : null,
    bookingCutoffAt: row.booking_cutoff_at ? new Date(String(row.booking_cutoff_at)).toISOString() : null,
    capacity: num(row.capacity),
  };
}

export type PublicMapPayload = {
  pins: MapPin[];
  migrationRequired: boolean;
};

const CATALOG_SQL = CUSTOMER_CATALOG_PLACE_CATEGORIES.map((category) => `'${category}'`).join(", ");

function venueDirectorySql(withPhotos: boolean) {
  const photo = withPhotos
    ? `,
           (
             SELECT vp.src FROM venue_photos vp
             WHERE vp.venue_id = v.id
             ORDER BY vp.sort_order ASC, vp.created_at ASC
             LIMIT 1
           ) AS venue_photo_src`
    : `, NULL::text AS venue_photo_src`;
  return `
    SELECT v.id::text AS id, v.name, v.slug, v.place_category, v.address, v.neighborhood, v.city,
           v.latitude, v.longitude, v.content_status, v.directory_active, v.archived_at,
           v.age_requirement,
           ${HERO_SQL} AS hero_photo_url
           ${photo}
    FROM venues v
    WHERE v.archived_at IS NULL
      AND COALESCE(v.directory_active, true) = true
      AND v.place_category IN (${CATALOG_SQL})
    ORDER BY v.name ASC
  `;
}

async function directoryVenues(): Promise<Row[]> {
  const sql = getSql();
  try {
    return (await sql.query(venueDirectorySql(true))) as Row[];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/venue_photos|42P01/i.test(message)) throw error;
    return (await sql.query(venueDirectorySql(false))) as Row[];
  }
}

function rowToVenueInput(row: Row): MapVenueInput {
  const id = String(row.id);
  return {
    id,
    name: text(row.name) ?? "",
    slug: text(row.slug),
    placeCategory: text(row.place_category),
    address: text(row.address),
    neighborhood: text(row.neighborhood),
    city: text(row.city),
    latitude: num(row.latitude),
    longitude: num(row.longitude),
    contentStatus: text(row.content_status),
    imageUrl: dashboardVenuePhoto(text(row.hero_photo_url), id) || dashboardVenuePhoto(text(row.venue_photo_src), id),
    ageRequirement: text(row.age_requirement),
    archived: row.archived_at != null && String(row.archived_at).trim() !== "",
    directoryActive: row.directory_active !== false && row.directory_active !== "false",
  };
}

export async function listPublicMapPins(): Promise<PublicMapPayload> {
  try {
    await fillMissingVenueCoordinates();
  } catch {
    // A geocoder failure leaves stored coordinates as they are. Nothing is invented.
  }
  const [loaded, venues] = await Promise.all([rows(true), directoryVenues()]);
  const inputs = loaded.rows.map(rowToMapInput);
  let spots = new Map<string, number>();
  try {
    const { remainingVenueSpotsMap } = await import("@/lib/catalog/guest-list");
    const nightclubIds = inputs
      .filter(
        (input) =>
          experienceSlugForNight({
            category: input.category,
            eventType: input.eventType,
            placeCategory: input.placeCategory,
          }) === "nightclub",
      )
      .map((input) => input.id);
    spots = await remainingVenueSpotsMap(nightclubIds);
    // Non-nightclub events only get a count when they carry an explicit capacity.
    const nightclubSet = new Set(nightclubIds);
    const others = inputs.map((input) => input.id).filter((id) => !nightclubSet.has(id));
    const capped = await remainingVenueSpotsMap(others, { defaultCap: null });
    for (const [id, left] of capped) spots.set(id, left);
  } catch {
    spots = new Map();
  }
  const eventPins = inputs
    .map((input) =>
      toMapPin({
        ...input,
        spotsRemaining: spots.has(input.id) ? spots.get(input.id) : undefined,
      }),
    )
    .filter((pin): pin is MapPin => pin != null);
  const venuePins = venues.map(rowToVenueInput).map(toVenueMapPin).filter((pin): pin is MapPin => pin != null);
  const seen = new Set(eventPins.map((pin) => pin.id));
  const pins = [...eventPins, ...venuePins.filter((pin) => !seen.has(pin.id))];
  return { pins, migrationRequired: loaded.migrationRequired };
}

export type OperatorLocationRow = {
  id: string;
  name: string;
  venueName: string;
  category: string | null;
  placeCategory: string | null;
  discoveryStatus: string | null;
  importStatus: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  locationVerified: boolean;
  includedCopy: string | null;
  onPublicMap: boolean;
  yacht: boolean;
};

export async function listOperatorLocations(): Promise<{ locations: OperatorLocationRow[]; migrationRequired: boolean }> {
  const loaded = await rows(false);
  const locations = loaded.rows.map((row) => {
    const input = rowToMapInput(row);
    const pin = toMapPin(input);
    const yacht = [input.category, input.eventType, input.placeCategory].some((value) => /\byacht\b/i.test(String(value ?? "")));
    return {
      id: input.id,
      name: input.name,
      venueName: input.venueName,
      category: input.category ?? null,
      placeCategory: input.placeCategory ?? null,
      discoveryStatus: input.discoveryStatus ?? null,
      importStatus: input.importStatus ?? null,
      address: input.eventAddress ?? null,
      latitude: input.eventLatitude ?? null,
      longitude: input.eventLongitude ?? null,
      locationVerified: input.locationVerified === true,
      includedCopy: input.includedCopy ?? null,
      onPublicMap: pin != null,
      yacht,
    };
  });
  return { locations, migrationRequired: loaded.migrationRequired };
}
