/**
 * Phase 2 venue categories (Andy PDF §2) — pure helpers, safe for client + server.
 * Multi-select tokens live in venues.place_categories; the first one also maps to the
 * legacy single venues.place_category column (constrained set used by Places/Discover).
 */

export const VENUE_PLACE_CATEGORIES = [
  "nightclub",
  "restaurant",
  "dinner_party",
  "lounge",
  "rooftop",
  "beach_club",
  "yacht",
] as const;

export type VenuePlaceCategory = (typeof VENUE_PLACE_CATEGORIES)[number];

export const VENUE_PLACE_CATEGORY_LABEL: Record<VenuePlaceCategory, string> = {
  nightclub: "Nightclub",
  restaurant: "Dinner",
  dinner_party: "Dinner Party",
  lounge: "Lounge",
  rooftop: "Rooftop",
  beach_club: "Beach Club",
  yacht: "Yacht",
};

/** Legacy venues.place_category values (see venues_place_category_check). */
export type LegacyPlaceCategory = "nightlife" | "dining" | "rooftops" | "beach_clubs" | "yacht";

export const PLACE_CATEGORY_TO_LEGACY: Record<VenuePlaceCategory, LegacyPlaceCategory> = {
  nightclub: "nightlife",
  restaurant: "dining",
  dinner_party: "dining",
  lounge: "nightlife",
  rooftop: "rooftops",
  beach_club: "beach_clubs",
  yacht: "yacht",
};

export function isVenuePlaceCategory(value: unknown): value is VenuePlaceCategory {
  return typeof value === "string" && (VENUE_PLACE_CATEGORIES as readonly string[]).includes(value);
}

/** Keep only known tokens, de-duplicated, preserving the order given (first = primary). */
export function normalizePlaceCategories(input: unknown): VenuePlaceCategory[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<VenuePlaceCategory>();
  for (const item of input) {
    const token = typeof item === "string" ? item.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
    if (isVenuePlaceCategory(token)) seen.add(token);
  }
  return [...seen];
}

/** Primary legacy category from the first PDF category; null when none selected. */
export function legacyPlaceCategoryFor(categories: readonly string[] | null | undefined): LegacyPlaceCategory | null {
  const first = normalizePlaceCategories(categories ?? [])[0];
  return first ? PLACE_CATEGORY_TO_LEGACY[first] : null;
}

export function placeCategoryLabels(categories: readonly string[] | null | undefined): string[] {
  return normalizePlaceCategories(categories ?? []).map((token) => VENUE_PLACE_CATEGORY_LABEL[token]);
}

/** Reverse map used when a venue only has the legacy single category. */
export function placeCategoriesFromLegacy(legacy: string | null | undefined): VenuePlaceCategory[] {
  switch (legacy) {
    case "nightlife":
    case "live_music":
      return ["nightclub"];
    case "dining":
      return ["restaurant"];
    case "rooftops":
      return ["rooftop"];
    case "beach_clubs":
      return ["beach_club"];
    case "yacht":
      return ["yacht"];
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// Archive vs deactivate
// ---------------------------------------------------------------------------

export type VenueLifecycle = "active" | "inactive" | "archived";

export type VenueLifecycleFlags = { directoryActive: boolean | null | undefined; archivedAt: string | Date | null | undefined };

/** archived wins over inactive. A null/undefined directory_active counts as active (legacy rows). */
export function venueLifecycle(flags: VenueLifecycleFlags): VenueLifecycle {
  if (flags.archivedAt) return "archived";
  return flags.directoryActive === false ? "inactive" : "active";
}

export const VENUE_LIFECYCLE_LABEL: Record<VenueLifecycle, string> = {
  active: "Active",
  inactive: "Inactive",
  archived: "Archived",
};

/** Only active, non-archived venues are public (Discover/Places) and bookable. */
export function venueIsPublic(flags: VenueLifecycleFlags): boolean {
  return venueLifecycle(flags) === "active";
}

/** Column values to persist for each lifecycle transition. Deactivate never archives; archive always hides. */
export function venueLifecycleColumns(action: "activate" | "deactivate" | "archive" | "restore"): {
  directoryActive: boolean;
  clearArchivedAt: boolean;
  setArchivedAt: boolean;
} {
  switch (action) {
    case "activate":
      return { directoryActive: true, clearArchivedAt: true, setArchivedAt: false };
    case "restore":
      // Restore from archive returns to Inactive so an operator re-publishes deliberately.
      return { directoryActive: false, clearArchivedAt: true, setArchivedAt: false };
    case "deactivate":
      return { directoryActive: false, clearArchivedAt: false, setArchivedAt: false };
    case "archive":
      return { directoryActive: false, clearArchivedAt: false, setArchivedAt: true };
  }
}

export const ARCHIVE_VENUE_CONFIRM =
  "Archive this venue? It will be hidden from the directory and Discover and stop taking bookings. Booking and payment history is preserved.";

// ---------------------------------------------------------------------------
// Operating hours (venues.operating_hours jsonb)
// ---------------------------------------------------------------------------

export const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export const WEEKDAY_LABEL: Record<WeekdayKey, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

export type OperatingHours = Partial<Record<WeekdayKey, { open: string; close: string }>>;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Drop unknown days / malformed times; a day without both valid times is treated as closed. */
export function normalizeOperatingHours(input: unknown): OperatingHours {
  const out: OperatingHours = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  const record = input as Record<string, unknown>;
  for (const day of WEEKDAY_KEYS) {
    const value = record[day];
    if (!value || typeof value !== "object") continue;
    const { open, close } = value as { open?: unknown; close?: unknown };
    if (typeof open === "string" && typeof close === "string" && HHMM.test(open) && HHMM.test(close)) {
      out[day] = { open, close };
    }
  }
  return out;
}

function clock12(value: string): string {
  const [h, m] = value.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour} ${suffix}` : `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** Human summary, e.g. "Fri 10 PM–4 AM · Sat 10 PM–4 AM". Empty string when closed every day. */
export function summarizeOperatingHours(hours: unknown): string {
  const normalized = normalizeOperatingHours(hours);
  return WEEKDAY_KEYS.filter((day) => normalized[day])
    .map((day) => `${WEEKDAY_LABEL[day]} ${clock12(normalized[day]!.open)}–${clock12(normalized[day]!.close)}`)
    .join(" · ");
}

// ---------------------------------------------------------------------------
// Gallery (venues.gallery jsonb array of URL strings)
// ---------------------------------------------------------------------------

export const VENUE_GALLERY_MAX = 12;

export function normalizeGallery(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const urls: string[] = [];
  for (const item of input) {
    const url = typeof item === "string" ? item.trim() : "";
    if (url && (/^https?:\/\//i.test(url) || url.startsWith("/photos/")) && !urls.includes(url)) urls.push(url);
  }
  return urls.slice(0, VENUE_GALLERY_MAX);
}

/** Storage slot number encoded in a gallery URL (`.../gallery/{n}.ext`), or null for external URLs. */
export function gallerySlotOf(url: string): number | null {
  const match = /\/gallery\/(\d+)\.(?:jpg|png|webp)(?:[?#].*)?$/i.exec(url);
  return match ? Number(match[1]) : null;
}

/** Smallest free storage slot (0-based) for a new gallery upload; -1 when the gallery is full. */
export function nextGallerySlot(gallery: readonly string[]): number {
  if (gallery.length >= VENUE_GALLERY_MAX) return -1;
  const used = new Set(gallery.map(gallerySlotOf).filter((n): n is number => n !== null));
  for (let n = 0; n < VENUE_GALLERY_MAX; n += 1) if (!used.has(n)) return n;
  return -1;
}
