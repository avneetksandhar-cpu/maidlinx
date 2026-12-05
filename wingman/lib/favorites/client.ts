/**
 * Shared browser helpers for:
 * - Discover / experience hearts
 * - My Bookings → My Likes (see `@/features/bookings/likes`)
 *
 * Contract (single API):
 * - GET  /api/favorites              → { ids, backend, ... }  (heart state)
 * - GET  /api/favorites?events=1     → { ids, rows: FavouriteLikeRow[], events, ... }
 * - POST /api/favorites { experienceId } → { ok, saved, backend, ... }
 *   experienceId is an event id, or `venue-{venueId}` for a venue.
 */

import type { EventNightCardModel } from "@/components/discover/EventNightCard";

export type FavouriteLikeRow = {
  id: string;
  kind?: "event" | "venue";
  missing: boolean;
  card: EventNightCardModel | null;
  href?: string;
  customerStatus?: string;
  canBook?: boolean;
  bookable?: boolean;
};

export type FavouritesListPayload = {
  ids: string[];
  rows: FavouriteLikeRow[];
  events?: unknown[];
  backend?: string;
  supabaseConfigured?: boolean;
  missingEnv?: string[];
  identity?: string;
  note?: string;
};

export type FavouriteToggleResult =
  | { ok: true; saved: boolean; backend?: string }
  | { ok: false; status: number };

export async function fetchFavouriteIds(): Promise<{ ok: true; ids: string[] } | { ok: false; status: number }> {
  const response = await fetch("/api/favorites");
  if (!response.ok) return { ok: false, status: response.status };
  const payload = (await response.json()) as { ids?: string[] };
  return { ok: true, ids: payload.ids ?? [] };
}

/** My Likes cards — live metadata, unbookable omitted by the API. */
export async function fetchFavouriteLikes(): Promise<
  { ok: true; payload: FavouritesListPayload } | { ok: false; status: number }
> {
  const response = await fetch("/api/favorites?events=1");
  if (!response.ok) return { ok: false, status: response.status };
  const payload = (await response.json()) as FavouritesListPayload & { rows?: FavouriteLikeRow[] };
  const rows = payload.rows ?? [];
  return {
    ok: true,
    payload: {
      ids: payload.ids ?? rows.map((row) => row.id),
      rows,
      events: payload.events,
      backend: payload.backend,
      supabaseConfigured: payload.supabaseConfigured,
      missingEnv: payload.missingEnv,
      identity: payload.identity,
      note: payload.note,
    },
  };
}

export async function toggleFavouriteEvent(experienceId: string): Promise<FavouriteToggleResult> {
  const response = await fetch("/api/favorites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ experienceId }),
  });
  if (!response.ok) return { ok: false, status: response.status };
  const payload = (await response.json()) as { saved?: boolean; backend?: string };
  return { ok: true, saved: Boolean(payload.saved), backend: payload.backend };
}
