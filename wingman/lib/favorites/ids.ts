/** Stored like id for a venue. Same `venue-` prefix as open venue booking pages. */
export const VENUE_LIKE_PREFIX = "venue-";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function venueLikeId(venueId: string): string {
  return `${VENUE_LIKE_PREFIX}${venueId}`;
}

export function venueIdFromLike(id: string | null | undefined): string | null {
  if (!id?.startsWith(VENUE_LIKE_PREFIX)) return null;
  const raw = id.slice(VENUE_LIKE_PREFIX.length);
  return UUID.test(raw) ? raw : null;
}
