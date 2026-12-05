/**
 * Decide whether a Places search result is the Miami venue.
 * Same names in other cities are not linked. Two plausible Miami hits stay ambiguous.
 */

export const MIAMI_PLACE_BOUNDS = { south: 25.4, north: 25.98, west: -80.6, east: -80.03 };

export type PlaceCandidate = {
  placeId: string;
  name: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  businessStatus?: string | null;
};

export type PlaceMatchDecision =
  | { status: "matched"; candidate: PlaceCandidate; score: number }
  | { status: "ambiguous"; candidates: PlaceCandidate[] }
  | { status: "unresolved" };

const STOP = new Set(["miami", "beach", "fl", "florida", "the", "at", "and", "of", "club", "restaurant"]);

function norm(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(value: string): string[] {
  return norm(value)
    .split(" ")
    .filter((token) => token.length > 1 && !STOP.has(token));
}

export function insideMiami(latitude: number, longitude: number): boolean {
  return (
    latitude >= MIAMI_PLACE_BOUNDS.south &&
    latitude <= MIAMI_PLACE_BOUNDS.north &&
    longitude >= MIAMI_PLACE_BOUNDS.west &&
    longitude <= MIAMI_PLACE_BOUNDS.east
  );
}

export function venueQueryFingerprint(input: {
  name: string;
  address?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): string {
  const lat = input.latitude == null || !Number.isFinite(input.latitude) ? "" : input.latitude.toFixed(3);
  const lng = input.longitude == null || !Number.isFinite(input.longitude) ? "" : input.longitude.toFixed(3);
  return [norm(input.name), norm(input.address ?? ""), norm(input.city ?? "miami"), lat, lng].join("|");
}

function streetNumber(address: string | null | undefined): string | null {
  const match = String(address ?? "").match(/\b(\d{2,6})\b/);
  return match?.[1] ?? null;
}

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function scoreCandidate(
  venue: { name: string; address?: string | null; latitude?: number | null; longitude?: number | null },
  candidate: PlaceCandidate,
): number {
  const wanted = tokens(venue.name);
  const found = new Set(tokens(`${candidate.name} ${candidate.formattedAddress}`));
  const overlap = wanted.filter((token) => found.has(token)).length;
  let score = wanted.length === 0 ? 0 : Math.round((overlap / wanted.length) * 50);
  if (norm(candidate.name).includes(norm(venue.name)) || norm(venue.name).includes(norm(candidate.name))) score += 20;
  const number = streetNumber(venue.address);
  if (number) {
    score += candidate.formattedAddress.includes(number) ? 25 : -20;
  }
  if (
    venue.latitude != null &&
    venue.longitude != null &&
    Number.isFinite(venue.latitude) &&
    Number.isFinite(venue.longitude)
  ) {
    const km = distanceKm(venue.latitude, venue.longitude, candidate.latitude, candidate.longitude);
    if (km <= 0.4) score += 30;
    else if (km <= 2) score += 12;
    else if (km > 15) score -= 40;
  }
  if (/miami/i.test(candidate.formattedAddress)) score += 8;
  return score;
}

export function decidePlaceMatch(input: {
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  candidates: PlaceCandidate[];
}): PlaceMatchDecision {
  const local = input.candidates.filter(
    (candidate) =>
      candidate.placeId &&
      Number.isFinite(candidate.latitude) &&
      Number.isFinite(candidate.longitude) &&
      insideMiami(candidate.latitude, candidate.longitude),
  );
  if (local.length === 0) return { status: "unresolved" };
  const ranked = local
    .map((candidate) => ({ candidate, score: scoreCandidate(input, candidate) }))
    .sort((a, b) => b.score - a.score || a.candidate.placeId.localeCompare(b.candidate.placeId));
  const best = ranked[0];
  if (!best || best.score < 55) return { status: "unresolved" };
  const number = streetNumber(input.address);
  const close = ranked.filter((row) => row.score >= 55 && best.score - row.score < 12);
  if (close.length > 1) {
    if (number) {
      const numbered = close.filter((row) => row.candidate.formattedAddress.includes(number));
      if (numbered.length === 1) return { status: "matched", candidate: numbered[0].candidate, score: numbered[0].score };
    }
    return { status: "ambiguous", candidates: close.map((row) => row.candidate) };
  }
  return { status: "matched", candidate: best.candidate, score: best.score };
}
