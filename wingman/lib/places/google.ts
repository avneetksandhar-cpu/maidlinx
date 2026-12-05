/**
 * Places API (New), server-side only.
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are OAuth and are never read here.
 * Persist the Place ID. Hours are fetched for display and cached briefly by the caller.
 * Field masks stay limited to the fields this feature uses.
 */

import type { GooglePeriod } from "@/lib/places/hours";

export const GOOGLE_PLACES_ENV = ["GOOGLE_PLACES_API_KEY", "GOOGLE_MAPS_API_KEY"] as const;

const SEARCH_MASK = "places.id,places.displayName,places.formattedAddress,places.location,places.businessStatus";
const DETAILS_MASK = "id,businessStatus,regularOpeningHours,currentOpeningHours,timeZone";

export type GooglePlaceHit = {
  placeId: string;
  name: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  businessStatus: string | null;
};

export type GoogleHoursPayload = {
  placeId: string;
  businessStatus: string | null;
  timezone: string | null;
  regularPeriods: GooglePeriod[];
  currentPeriods: GooglePeriod[];
};

export type GoogleFailure = { ok: false; reason: "missing_key" | "quota" | "timeout" | "failed" };

function placesKey(): string | null {
  for (const name of GOOGLE_PLACES_ENV) {
    const value = process.env[name]?.trim() ?? "";
    if (value.length > 10 && !value.includes("SENSITIVE") && !value.startsWith("[")) return value;
  }
  return null;
}

export function googlePlacesConfigured(): boolean {
  return Boolean(placesKey());
}

async function placesFetch(url: string, init: RequestInit): Promise<{ ok: true; body: unknown } | GoogleFailure> {
  const key = placesKey();
  if (!key) return { ok: false, reason: "missing_key" };
  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        ...(init.headers ?? {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 429) return { ok: false, reason: "quota" };
    if (!response.ok) return { ok: false, reason: "failed" };
    return { ok: true, body: await response.json() };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") return { ok: false, reason: "timeout" };
    return { ok: false, reason: "failed" };
  }
}

export async function searchGooglePlaces(input: {
  textQuery: string;
  latitude?: number | null;
  longitude?: number | null;
}): Promise<{ ok: true; places: GooglePlaceHit[] } | GoogleFailure> {
  const biasLat = input.latitude ?? 25.7617;
  const biasLng = input.longitude ?? -80.1918;
  const radius = input.latitude != null && input.longitude != null ? 8000 : 45000;
  const result = await placesFetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "X-Goog-FieldMask": SEARCH_MASK },
    body: JSON.stringify({
      textQuery: input.textQuery,
      pageSize: 5,
      regionCode: "US",
      locationBias: {
        circle: { center: { latitude: biasLat, longitude: biasLng }, radius },
      },
    }),
  });
  if (!result.ok) return result;
  const places = (result.body as { places?: Array<Record<string, unknown>> }).places ?? [];
  const hits: GooglePlaceHit[] = [];
  for (const place of places) {
    const placeId = String(place.id ?? "").replace(/^places\//, "");
    const location = place.location as { latitude?: number; longitude?: number } | undefined;
    const latitude = Number(location?.latitude);
    const longitude = Number(location?.longitude);
    if (!placeId || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const display = place.displayName as { text?: string } | undefined;
    hits.push({
      placeId,
      name: String(display?.text ?? ""),
      formattedAddress: String(place.formattedAddress ?? ""),
      latitude,
      longitude,
      businessStatus: place.businessStatus ? String(place.businessStatus) : null,
    });
  }
  return { ok: true, places: hits };
}

export async function fetchGoogleHours(placeId: string): Promise<{ ok: true; hours: GoogleHoursPayload } | GoogleFailure> {
  const id = placeId.replace(/^places\//, "").trim();
  if (!id) return { ok: false, reason: "failed" };
  const result = await placesFetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`, {
    method: "GET",
    headers: { "X-Goog-FieldMask": DETAILS_MASK },
  });
  if (!result.ok) return result;
  const body = result.body as {
    id?: string;
    businessStatus?: string;
    timeZone?: { id?: string };
    regularOpeningHours?: { periods?: GooglePeriod[] };
    currentOpeningHours?: { periods?: GooglePeriod[] };
  };
  return {
    ok: true,
    hours: {
      placeId: String(body.id ?? id).replace(/^places\//, ""),
      businessStatus: body.businessStatus ?? null,
      timezone: body.timeZone?.id ?? null,
      regularPeriods: body.regularOpeningHours?.periods ?? [],
      currentPeriods: body.currentOpeningHours?.periods ?? [],
    },
  };
}
