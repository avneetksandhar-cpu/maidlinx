import { getSql } from "@/lib/neon";
import { CUSTOMER_CATALOG_PLACE_CATEGORIES } from "@/lib/places/catalog";

/**
 * Server geocoding only. GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are OAuth
 * and are never read here. A missing key leaves coordinates null.
 */
const SERVER_GEOCODE_ENV = ["GOOGLE_MAPS_API_KEY", "GOOGLE_GEOCODING_API_KEY"] as const;

/** Miami-Dade window. Broward and beyond are not accepted as a Miami pin. */
const MIAMI_BOUNDS = { south: 25.4, north: 25.98, west: -80.6, east: -80.03 };

export type GeocodeVerdict =
  | { status: "verified"; latitude: number; longitude: number }
  | { status: "ambiguous" }
  | { status: "failed" };

type GeocodeResult = {
  partial_match?: boolean;
  formatted_address?: string;
  geometry?: {
    location_type?: string;
    location?: { lat?: number; lng?: number };
  };
};

export type GeocodeFillResult = {
  attempted: boolean;
  verified: string[];
  ambiguous: string[];
  failed: string[];
};

export function serverGeocodeKey(): string | null {
  for (const name of SERVER_GEOCODE_ENV) {
    const value = process.env[name]?.trim() ?? "";
    if (value) return value;
  }
  return null;
}

export function verdictFromGeocoder(payload: { status?: string; results?: GeocodeResult[] } | null | undefined): GeocodeVerdict {
  const results = payload?.results ?? [];
  if (!payload || payload.status !== "OK") return { status: "failed" };
  if (results.length !== 1) return { status: results.length > 1 ? "ambiguous" : "failed" };
  const result = results[0];
  if (result?.partial_match) return { status: "ambiguous" };
  const type = result?.geometry?.location_type ?? "";
  if (type === "APPROXIMATE" || !type) return { status: "ambiguous" };
  const latitude = result?.geometry?.location?.lat;
  const longitude = result?.geometry?.location?.lng;
  if (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { status: "failed" };
  }
  if (latitude < MIAMI_BOUNDS.south || latitude > MIAMI_BOUNDS.north || longitude < MIAMI_BOUNDS.west || longitude > MIAMI_BOUNDS.east) {
    return { status: "failed" };
  }
  return { status: "verified", latitude, longitude };
}

function normAddress(address: string): string {
  return address.trim().toLowerCase().replace(/\s+/g, " ");
}

async function geocodeAddress(address: string, key: string): Promise<GeocodeVerdict> {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", address);
  url.searchParams.set("key", key);
  url.searchParams.set("region", "us");
  url.searchParams.set("components", "country:US|administrative_area:FL");
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) return { status: "failed" };
  return verdictFromGeocoder((await response.json()) as { status?: string; results?: GeocodeResult[] });
}

/**
 * Fills missing venue coordinates only when a server geocoding key exists.
 * Verified matches are stored on the venue and in venue_geocode_cache.
 * Ambiguous and failed matches are cached and are not pinned.
 */
export async function fillMissingVenueCoordinates(): Promise<GeocodeFillResult> {
  const key = serverGeocodeKey();
  if (!key) return { attempted: false, verified: [], ambiguous: [], failed: [] };

  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS venue_geocode_cache (
      venue_id uuid PRIMARY KEY,
      address_norm text NOT NULL,
      status text NOT NULL,
      latitude double precision,
      longitude double precision,
      checked_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  const categories = CUSTOMER_CATALOG_PLACE_CATEGORIES.map((category) => `'${category}'`).join(", ");
  const candidates = (await sql.query(`
    SELECT v.id::text AS id, v.name, v.address
    FROM venues v
    WHERE v.archived_at IS NULL
      AND COALESCE(v.directory_active, true) = true
      AND v.place_category IN (${categories})
      AND v.latitude IS NULL
      AND v.longitude IS NULL
      AND v.address IS NOT NULL
      AND btrim(v.address) <> ''
      AND (v.city IS NULL OR v.city ILIKE '%miami%')
    ORDER BY v.name ASC
    LIMIT 25
  `)) as Array<{ id: string; name: string; address: string }>;

  const verified: string[] = [];
  const ambiguous: string[] = [];
  const failed: string[] = [];

  for (const venue of candidates) {
    const address = String(venue.address ?? "").trim();
    const name = String(venue.name ?? "").trim() || venue.id;
    const addressNorm = normAddress(address);
    if (!addressNorm) {
      failed.push(name);
      continue;
    }
    const cached = (await sql`
      SELECT status, address_norm, latitude, longitude
      FROM venue_geocode_cache
      WHERE venue_id = ${venue.id}::uuid
      LIMIT 1
    `) as Array<{ status: string; address_norm: string; latitude: number | null; longitude: number | null }>;
    const hit = cached[0];
    if (hit && hit.address_norm === addressNorm) {
      if (hit.status === "verified" && hit.latitude != null && hit.longitude != null) {
        await sql`
          UPDATE venues
          SET latitude = ${hit.latitude}, longitude = ${hit.longitude}
          WHERE id = ${venue.id}::uuid AND latitude IS NULL AND longitude IS NULL
        `;
        verified.push(name);
      } else if (hit.status === "ambiguous") {
        ambiguous.push(name);
      } else {
        failed.push(name);
      }
      continue;
    }

    let verdict: GeocodeVerdict;
    try {
      verdict = await geocodeAddress(address, key);
    } catch {
      failed.push(name);
      continue;
    }

    if (verdict.status === "verified") {
      await sql`
        UPDATE venues
        SET latitude = ${verdict.latitude}, longitude = ${verdict.longitude}
        WHERE id = ${venue.id}::uuid AND latitude IS NULL AND longitude IS NULL
      `;
      await sql`
        INSERT INTO venue_geocode_cache (venue_id, address_norm, status, latitude, longitude, checked_at)
        VALUES (${venue.id}::uuid, ${addressNorm}, 'verified', ${verdict.latitude}, ${verdict.longitude}, now())
        ON CONFLICT (venue_id) DO UPDATE
        SET address_norm = EXCLUDED.address_norm,
            status = EXCLUDED.status,
            latitude = EXCLUDED.latitude,
            longitude = EXCLUDED.longitude,
            checked_at = now()
      `;
      verified.push(name);
      continue;
    }

    await sql`
      INSERT INTO venue_geocode_cache (venue_id, address_norm, status, latitude, longitude, checked_at)
      VALUES (${venue.id}::uuid, ${addressNorm}, ${verdict.status}, NULL, NULL, now())
      ON CONFLICT (venue_id) DO UPDATE
      SET address_norm = EXCLUDED.address_norm,
          status = EXCLUDED.status,
          latitude = NULL,
          longitude = NULL,
          checked_at = now()
    `;
    if (verdict.status === "ambiguous") ambiguous.push(name);
    else failed.push(name);
  }

  return { attempted: true, verified, ambiguous, failed };
}

/**
 * Move a saved venue's pin to its current address.
 * Events that do not have their own address move with the venue.
 * A failed lookup leaves the previous pin in place.
 */
export async function pinSavedVenue(venueId: string): Promise<boolean> {
  const key = serverGeocodeKey();
  if (!key || !/^[0-9a-f-]{36}$/i.test(venueId)) return false;
  const sql = getSql();
  const rows = (await sql`
    SELECT address, city FROM venues WHERE id = ${venueId}::uuid LIMIT 1
  `) as Array<{ address: string | null; city: string | null }>;
  const address = String(rows[0]?.address ?? "").trim();
  if (address.length < 4) return false;
  const city = String(rows[0]?.city ?? "").trim() || "Miami, FL";
  let verdict: GeocodeVerdict;
  try {
    verdict = await geocodeAddress(`${address}, ${city}`, key);
  } catch {
    return false;
  }
  if (verdict.status !== "verified") return false;
  await sql`
    UPDATE venues
    SET latitude = ${verdict.latitude}::float8,
        longitude = ${verdict.longitude}::float8
    WHERE id = ${venueId}::uuid
  `;
  await sql`
    UPDATE events
    SET latitude = ${verdict.latitude}::float8,
        longitude = ${verdict.longitude}::float8,
        updated_at = now()
    WHERE venue_id = ${venueId}::uuid
      AND (address IS NULL OR btrim(address) = '')
  `;
  return true;
}
