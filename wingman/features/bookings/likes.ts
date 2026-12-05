/**
 * Shared entry for My Bookings → My Likes.
 *
 * Discover / experience hearts and this tab share ONE API:
 *   POST /api/favorites { experienceId }  — toggle (event id or venue-{id})
 *   GET  /api/favorites?events=1          — live venue + event cards (drafts/archived omitted)
 *
 * BookingsScreen should import:
 *   MY_LIKES_TAB, fetchFavouriteLikes, toggleFavouriteEvent, bookableLikedEvents,
 *   EventNightCard, FavouriteLikeRow / LikedFavoriteRow
 */

export {
  fetchFavouriteIds,
  fetchFavouriteLikes,
  toggleFavouriteEvent,
  type FavouriteLikeRow,
  type FavouritesListPayload,
} from "@/lib/favorites/client";

export { EventNightCard, type EventNightCardModel } from "@/components/discover/EventNightCard";

import type { FavouriteLikeRow } from "@/lib/favorites/client";

/** Deep-link: /bookings?tab=likes */
export const MY_LIKES_TAB = "likes" as const;

/** Alias used by BookingsScreen / tests. */
export type LikedFavoriteRow = FavouriteLikeRow;

/**
 * Client safety net: drop rows the server could not resolve to a public card.
 * Drafts and archived listings are already omitted by the API.
 */
export function bookableLikedEvents(rows: LikedFavoriteRow[]): LikedFavoriteRow[] {
  return rows.filter((row) => !row.missing && Boolean(row.card));
}
