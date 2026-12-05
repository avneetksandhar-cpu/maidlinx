/**
 * Pure helpers that keep Discover steady while data refreshes in the background.
 * Root causes these guard against (reproduced on wingman-app.com):
 *  - SSR order ≠ /api/events order → every card (and its photo) jumped right after hydration.
 *  - A background refetch that came back empty/failed wiped a valid list.
 *  - Dedupe keyed on venue|name|date|time collapsed distinct events that share a title.
 *  - Out-of-order responses overwrote newer data.
 */

export type StableCard = {
  id: string;
  image: string | null;
  images: string[];
  photoLabel: string | null;
};

/** Unique by record id only. Distinct events that share a title/time are never merged. */
export function dedupeById<T extends { id?: unknown }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const id = String(item.id ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

/**
 * Merge a background refresh into what the user is already looking at:
 *  - never replace a populated list with an empty one
 *  - keep the on-screen order for records that still exist (new records go last)
 *  - keep the displayed photo unless the refresh carries a valid photo for the SAME record id
 */
export function mergeStableCards<T extends StableCard>(prev: T[], next: T[]): T[] {
  if (prev.length === 0) return next;
  if (next.length === 0) return prev;
  const nextById = new Map(next.map((card) => [card.id, card]));
  const kept: T[] = [];
  for (const old of prev) {
    const fresh = nextById.get(old.id);
    if (!fresh) continue;
    nextById.delete(old.id);
    kept.push(keepPhoto(old, fresh));
  }
  const added = next.filter((card) => nextById.has(card.id));
  return [...kept, ...added];
}

function keepPhoto<T extends StableCard>(old: T, fresh: T): T {
  if (!old.image) return fresh;
  if (!fresh.image) {
    return { ...fresh, image: old.image, images: old.images.length ? old.images : [old.image], photoLabel: old.photoLabel };
  }
  return fresh;
}

/** Monotonic request guard: only the latest started request may commit its result. */
export function createLatestGuard() {
  let latest = 0;
  return {
    next(): number {
      latest += 1;
      return latest;
    },
    isLatest(ticket: number): boolean {
      return ticket === latest;
    },
    cancel(): void {
      latest += 1;
    },
  };
}

/** Add/remove an id without ever producing duplicates. */
export function toggleId(ids: string[], id: string, saved: boolean): string[] {
  const without = ids.filter((value) => value !== id);
  return saved ? [...without, id] : without;
}

export type DiscoverViewState = {
  filter: string;
  query: string;
  placeTab: string;
  closedDates: string[];
  calendarDate?: string;
  scrollY: number;
  /** Set only when the user left Discover through a card/place link, so Back can restore the view. */
  returning: boolean;
};

export const DISCOVER_VIEW_KEY = "wm-discover-view-v1";

const FILTERS = new Set(["all", "tonight", "tomorrow", "date", "weekend", "trending", "foryou", "nightlife", "dining", "yacht"]);
const TABS = new Set(["nightlife", "dining", "yacht"]);

/** Defensive parse of the saved Discover view (sessionStorage can hold anything). */
export const DISCOVER_VIEW_TTL_MS = 10 * 60 * 1000;

export function parseDiscoverView(raw: string | null | undefined, now = Date.now()): DiscoverViewState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<DiscoverViewState>;
    if (!value || typeof value !== "object") return null;
    const filter = typeof value.filter === "string" && FILTERS.has(value.filter) ? value.filter : "all";
    const placeTab = typeof value.placeTab === "string" && TABS.has(value.placeTab) ? value.placeTab : "nightlife";
    const query = typeof value.query === "string" ? value.query.slice(0, 120) : "";
    const closedDates = Array.isArray(value.closedDates)
      ? value.closedDates.filter((date): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date))
      : [];
    const calendarDate =
      typeof value.calendarDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.calendarDate) ? value.calendarDate : "";
    const scrollY = typeof value.scrollY === "number" && Number.isFinite(value.scrollY) && value.scrollY > 0 ? value.scrollY : 0;
    const savedAt = typeof (value as { savedAt?: unknown }).savedAt === "number" ? (value as { savedAt: number }).savedAt : 0;
    // A stale marker (user wandered elsewhere long ago) must not hijack a fresh Discover visit.
    const fresh = savedAt > 0 && now - savedAt >= 0 && now - savedAt <= DISCOVER_VIEW_TTL_MS;
    return { filter, query, placeTab, closedDates, calendarDate, scrollY, returning: value.returning === true && fresh };
  } catch {
    return null;
  }
}
