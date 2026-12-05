import { canStartWingmanCheckout } from "@/lib/catalog/availability";
import { customerFareText, storedInclusionLines } from "@/lib/catalog/customer-copy";
import { experienceSlugForNight } from "@/lib/catalog/match-experience";
import { dollarsFromCents, hasStoredExperiencePrice } from "@/lib/catalog/pricing";
import { isReservationConfirmed } from "@/features/bookings/model";
import { customerListingTitle } from "@/lib/events/public-name";
import { isAllowedTicketmasterCity } from "@/lib/events/ticketmaster-filter";
import { miamiCalendarDate } from "@/lib/events/timezone";
import { CUSTOMER_CATALOG_PLACE_CATEGORIES } from "@/lib/places/catalog";

/** Camera only. This is not a venue and is never drawn as a pin. */
export const MIAMI_CAMERA = { latitude: 25.7617, longitude: -80.1918 };

export const MY_NIGHT_EMPTY = "You don't have two confirmed bookings on the same night.";

export const MAP_FILTERS = [
  { id: "nightclub", label: "Nightclubs" },
  { id: "dinner", label: "Dinner" },
  { id: "yacht", label: "Yachts" },
  { id: "event", label: "Special events" },
] as const;

export type MapFilterId = (typeof MAP_FILTERS)[number]["id"];
export type MapCategoryId = MapFilterId | "vip" | "other";

export type MapExperienceInput = {
  id: string;
  venueId?: string | null;
  name: string;
  performer?: string | null;
  venueName: string;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
  bookingKind?: string | null;
  draft?: boolean;
  discoveryCandidate?: boolean;
  testFixture?: boolean;
  hidden?: boolean;
  stale?: boolean;
  merged?: boolean;
  discoveryStatus?: string | null;
  importStatus?: string | null;
  bookingStatus?: string | null;
  reservationStatus?: string | null;
  contentStatus?: string | null;
  contentSource?: string | null;
  venueAddress?: string | null;
  venueLatitude?: number | null;
  venueLongitude?: number | null;
  eventAddress?: string | null;
  eventLatitude?: number | null;
  eventLongitude?: number | null;
  locationVerified?: boolean;
  priceText?: string | null;
  priceMinCents?: number | null;
  experiencePriceCents?: number | null;
  imageUrl?: string | null;
  includedCopy?: string | null;
  startsAt?: string | null;
  bookingCutoffAt?: string | null;
  capacity?: number | null;
  spotsRemaining?: number | null;
  /** Admin catalog cents for this listing's experience slug. Seeds apply when this is absent. */
  catalogPriceCents?: number | null;
  /** Directory-active, in-scope, non-archived Miami venue. Its stored point may place an event. */
  venuePublic?: boolean;
  venueNeighborhood?: string | null;
  ageRequirement?: string | null;
  now?: Date;
};

export type MapPin = {
  id: string;
  venueId: string | null;
  name: string;
  venueName: string;
  category: MapCategoryId;
  categoryLabel: string;
  address: string;
  latitude: number;
  longitude: number;
  priceLabel: string | null;
  imageUrl: string | null;
  inclusions: string[];
  inclusionHeading: string | null;
  verified: boolean;
  canBook: boolean;
  bookHref: string;
  viewHref: string;
  startsAt: string | null;
  /** Venue pins are the directory place. Event pins are a listed experience. */
  kind: "event" | "venue";
};

export type NightStop = {
  id: string;
  title: string;
  venueName: string | null;
  startsAt: string;
  status: string;
  paymentStatus?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  eventId?: string | null;
};

export type MapPoint = {
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

function clean(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text ? text : null;
}

function finiteCoord(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? number : null;
}

function coordinatePair(latitude: unknown, longitude: unknown): { latitude: number; longitude: number } | null {
  const lat = finiteCoord(latitude);
  const lng = finiteCoord(longitude);
  if (lat == null || lng == null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}

export function isPublishedExperience(input: MapExperienceInput): boolean {
  if (input.draft || input.discoveryCandidate || input.testFixture || input.hidden || input.stale || input.merged) return false;
  if (String(input.bookingStatus ?? "") === "CANCELLED") return false;
  if (String(input.importStatus ?? "approved") !== "approved") return false;
  const discovery = String(input.discoveryStatus ?? "");
  if (discovery !== "discovery_ready" && discovery !== "bookable") return false;
  return true;
}

function isYacht(input: MapExperienceInput): boolean {
  return [input.category, input.eventType, input.placeCategory].some((value) => /\byacht\b/i.test(String(value ?? "")));
}

function mapCategory(input: MapExperienceInput): { id: MapCategoryId; label: string } {
  const raw = `${input.bookingKind ?? ""} ${input.category ?? ""} ${input.eventType ?? ""}`.toLowerCase();
  if (input.bookingKind === "vip_table" || /\bvip\b/.test(raw)) return { id: "vip", label: "VIP" };
  if (isYacht(input)) return { id: "yacht", label: "Yacht" };
  const slug = experienceSlugForNight({
    category: input.category,
    eventType: input.eventType,
    placeCategory: input.placeCategory,
  });
  if (slug === "nightclub") return { id: "nightclub", label: "Nightclub" };
  if (slug === "dinner") return { id: "dinner", label: "Dinner" };
  if (slug === "yacht") return { id: "yacht", label: "Yacht" };
  if (/\bevent\b/.test(raw)) return { id: "event", label: "Special event" };
  const fallback = clean(input.category) || clean(input.placeCategory) || "Experience";
  return { id: "other", label: fallback };
}

/** Sports, theatre, comedy, and film stay off the customer map. */
export function isOutOfCustomerCatalog(input: {
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
}): boolean {
  const hay = `${input.category ?? ""} ${input.eventType ?? ""} ${input.placeCategory ?? ""}`;
  return /\b(sports?|theat(?:re|er)|comedy|film)\b/i.test(hay);
}

/** Explicit under-21 admission stays out. Blank and "See source" are not an under-21 mark. 21+ stays. */
export function isUnder21Listing(age: string | null | undefined): boolean {
  const text = String(age ?? "").trim().toLowerCase();
  if (!text || text === "see source") return false;
  if (/\b21\s*\+/.test(text) || /\b21\s*(and|&)\s*(over|older|up)\b/.test(text)) return false;
  if (/\ball[-\s]?ages\b|\bfamily\b|\bchildren\b|\bkids\b/.test(text)) return true;
  return /(?:^|[^0-9])(?:1[0-8]|[0-9])\s*\+/.test(text);
}

export function isMiamiPlace(city: string | null | undefined): boolean {
  const text = clean(city);
  if (!text) return true;
  if (/miami/i.test(text)) return true;
  return isAllowedTicketmasterCity(text);
}

function venuePointAllowed(input: MapExperienceInput): boolean {
  if (input.contentStatus === "VERIFIED") return true;
  return input.venuePublic === true;
}

/**
 * Stored coordinates only. An event point wins. Otherwise a verified or public
 * venue point. No city-center fallback.
 */
export function resolveMapLocation(input: MapExperienceInput): { address: string; latitude: number; longitude: number } | null {
  const eventAddress = clean(input.eventAddress);
  const eventCoords = coordinatePair(input.eventLatitude, input.eventLongitude);
  const venueAddress = clean(input.venueAddress);
  const venueCoords = coordinatePair(input.venueLatitude, input.venueLongitude);
  const label = eventAddress || venueAddress || clean(input.venueNeighborhood) || clean(input.venueName) || clean(input.name);
  if (!label) return null;
  if (eventCoords) return { address: label, ...eventCoords };
  if (venueCoords && venuePointAllowed(input)) return { address: label, ...venueCoords };
  return null;
}

/** Stored price for this experience. A blank price stays hidden. */
export function storedExperiencePrice(input: Pick<MapExperienceInput, "priceText" | "priceMinCents">): string | null {
  const text = clean(input.priceText);
  if (text) return text;
  if (typeof input.priceMinCents === "number" && Number.isFinite(input.priceMinCents) && input.priceMinCents > 0) {
    return dollarsFromCents(input.priceMinCents);
  }
  return null;
}

/** Map cards show the listing's stored experience price only. Category seeds are not a price. */
function resolvedExperiencePrice(input: MapExperienceInput, categoryId: MapCategoryId): string | null {
  if (!hasStoredExperiencePrice(input.experiencePriceCents)) return null;
  const slug = categoryId === "dinner" || categoryId === "yacht" || categoryId === "nightclub" ? categoryId : null;
  const text = customerFareText({
    cents: input.experiencePriceCents,
    slug,
  });
  return text || dollarsFromCents(input.experiencePriceCents);
}

export function toMapPin(input: MapExperienceInput): MapPin | null {
  if (!input.id || !isPublishedExperience(input)) return null;
  if (isOutOfCustomerCatalog(input) || isUnder21Listing(input.ageRequirement)) return null;
  const location = resolveMapLocation(input);
  if (!location) return null;
  const category = mapCategory(input);
  if (category.id === "vip") return null;
  const priceLabel = resolvedExperiencePrice(input, category.id);
  const inclusions = storedInclusionLines(input.includedCopy);
  const canBook = canStartWingmanCheckout({
    discoveryStatus: input.discoveryStatus,
    importStatus: input.importStatus,
    bookingStatus: input.bookingStatus,
    reservationStatus: input.reservationStatus,
    stale: input.stale,
    merged: input.merged,
    startsAt: input.startsAt,
    bookingCutoffAt: input.bookingCutoffAt,
    capacity: input.capacity,
    now: input.now,
    spotsRemaining:
      category.id === "nightclub" || input.capacity != null ? input.spotsRemaining : undefined,
    venue: input.venueName,
    title: input.name,
    category: input.category,
    eventType: input.eventType,
    placeCategory: input.placeCategory,
  });
  return {
    id: input.id,
    venueId: input.venueId ?? null,
    name: customerListingTitle(clean(input.name) || clean(input.venueName) || "Experience", input.performer),
    venueName: clean(input.venueName) || clean(input.name) || "Venue",
    category: category.id,
    categoryLabel: category.label,
    address: location.address,
    latitude: location.latitude,
    longitude: location.longitude,
    priceLabel,
    imageUrl: clean(input.imageUrl),
    inclusions,
    inclusionHeading: inclusions.length === 0 ? null : priceLabel ? `What ${priceLabel} gets you` : "What's included",
    verified: input.contentStatus === "VERIFIED",
    canBook,
    bookHref: `/experience/${input.id}`,
    viewHref: `/experience/${input.id}`,
    startsAt: clean(input.startsAt),
    kind: "event",
  };
}

export type MapVenueInput = {
  id: string;
  name: string;
  slug?: string | null;
  placeCategory?: string | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  contentStatus?: string | null;
  imageUrl?: string | null;
  ageRequirement?: string | null;
  archived?: boolean;
  directoryActive?: boolean;
};

/** A directory venue pin. Only when that venue already has stored coordinates. */
export function toVenueMapPin(input: MapVenueInput): MapPin | null {
  const id = clean(input.id);
  const name = clean(input.name);
  if (!id || !name || input.archived || input.directoryActive === false) return null;
  if (isUnder21Listing(input.ageRequirement)) return null;
  const place = clean(input.placeCategory) ?? "";
  if (!(CUSTOMER_CATALOG_PLACE_CATEGORIES as readonly string[]).includes(place)) return null;
  if (isOutOfCustomerCatalog({ placeCategory: place, category: place })) return null;
  if (!isMiamiPlace(input.city)) return null;
  const coords = coordinatePair(input.latitude, input.longitude);
  if (!coords) return null;
  const category = mapCategory({
    id,
    name,
    venueName: name,
    placeCategory: place,
    category: place,
  });
  if (category.id !== "nightclub" && category.id !== "dinner" && category.id !== "yacht") return null;
  const slug = clean(input.slug);
  const href = slug ? `/place/${slug}` : `/venues/${id}`;
  return {
    id: `venue:${id}`,
    venueId: id,
    name,
    venueName: name,
    category: category.id,
    categoryLabel: category.label,
    address: clean(input.address) || clean(input.neighborhood) || name,
    latitude: coords.latitude,
    longitude: coords.longitude,
    priceLabel: null,
    imageUrl: clean(input.imageUrl),
    inclusions: [],
    inclusionHeading: null,
    verified: input.contentStatus === "VERIFIED",
    canBook: false,
    bookHref: href,
    viewHref: href,
    startsAt: null,
    kind: "venue",
  };
}

export function sheetModel(pin: MapPin) {
  const bookExperience = pin.kind === "event";
  return {
    experienceId: pin.id,
    priceLabel: pin.priceLabel,
    showBookNow: bookExperience,
    primaryLabel: bookExperience ? "Book Now" : "View venue",
    href: bookExperience ? pin.bookHref : pin.viewHref,
  };
}

export function visibleMapFilters(pins: MapPin[]) {
  const present = new Set(pins.map((pin) => pin.category));
  return MAP_FILTERS.filter((filter) => present.has(filter.id));
}

export type MapDateFilter = "all" | "tonight" | "weekend";
export type MapVibe = "all" | "high" | "upscale" | "chill" | "exclusive";

export function dollarsFromPriceLabel(label: string | null): number | null {
  if (!label) return null;
  const match = label.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function pinCalendarDate(startsAt: string | null): string {
  if (!startsAt) return "";
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return "";
  return miamiCalendarDate(date);
}

/**
 * Category, date, stored price, and vibe.
 * High energy is nightclub, upscale is dining, chill is yacht, exclusive is vip.
 */
export function applyExperienceFilters(
  pins: MapPin[],
  input: {
    category: string;
    dateFilter: MapDateFilter;
    priceMin: number;
    priceMax: number;
    vibe: MapVibe;
    today: string;
    weekend: { start: string; end: string };
  },
): MapPin[] {
  const narrowed = input.priceMin > 0 || input.priceMax < 5000;
  const byCategory = filterPins(pins, { category: input.category === "all" ? null : input.category });
  return byCategory.filter((pin) => {
    if (input.dateFilter !== "all") {
      const date = pinCalendarDate(pin.startsAt);
      if (input.dateFilter === "tonight" && date !== input.today) return false;
      if (input.dateFilter === "weekend" && (date < input.weekend.start || date > input.weekend.end)) return false;
    }
    if (narrowed) {
      const dollars = dollarsFromPriceLabel(pin.priceLabel);
      if (dollars == null || dollars < input.priceMin || dollars > input.priceMax) return false;
    }
    if (input.vibe === "high" && pin.category !== "nightclub") return false;
    if (input.vibe === "upscale" && pin.category !== "dinner") return false;
    if (input.vibe === "chill" && pin.category !== "yacht") return false;
    if (input.vibe === "exclusive" && pin.category !== "vip") return false;
    return true;
  });
}

export function filterPins(pins: MapPin[], input: { query?: string; category?: string | null }): MapPin[] {
  const query = String(input.query ?? "").trim().toLowerCase();
  const category = input.category && input.category !== "all" ? input.category : "";
  return pins.filter((pin) => {
    if (category && pin.category !== category) return false;
    if (!query) return true;
    return pin.venueName.toLowerCase().includes(query) || pin.name.toLowerCase().includes(query);
  });
}

function haversineMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Nearby order for the sheet. The distance is not shown. */
export function nearbyPins(pins: MapPin[], selectedId: string): MapPin[] {
  const current = pins.find((pin) => pin.id === selectedId);
  if (!current) return pins;
  return [...pins].sort((a, b) => {
    if (a.id === selectedId) return -1;
    if (b.id === selectedId) return 1;
    return haversineMeters(current, a) - haversineMeters(current, b);
  });
}

function mapPoint(input: MapPoint): string | null {
  const coords = coordinatePair(input.latitude, input.longitude);
  if (coords) return `${coords.latitude},${coords.longitude}`;
  return clean(input.address);
}

/** Opens the verified address, or the stored coordinates. Omitted when neither exists. */
export function directionsUrl(input: MapPoint & { apple?: boolean }): string | null {
  const destination = mapPoint(input);
  if (!destination) return null;
  if (input.apple) return `https://maps.apple.com/?daddr=${encodeURIComponent(destination)}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

export function directionsBetween(from: MapPoint, to: MapPoint, apple: boolean): string | null {
  const destination = mapPoint(to);
  if (!destination) return null;
  const origin = mapPoint(from);
  if (apple) {
    const params = new URLSearchParams();
    if (origin) params.set("saddr", origin);
    params.set("daddr", destination);
    return `https://maps.apple.com/?${params.toString()}`;
  }
  const params = new URLSearchParams({ api: "1", destination });
  if (origin) params.set("origin", origin);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function prefersAppleMaps(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator === "undefined" ? "" : navigator.userAgent);
  if (!ua) return false;
  return /iPhone|iPad|iPod|Macintosh/.test(ua);
}

/** A travel line only when a routing response already includes a duration. */
export function travelEstimate(route: { durationMinutes?: number | null } | null | undefined): string | null {
  const minutes = route?.durationMinutes;
  if (minutes == null || !Number.isFinite(minutes) || minutes < 0) return null;
  const rounded = Math.round(minutes);
  return rounded === 1 ? "1 minute" : `${rounded} minutes`;
}

export function isMapConfirmedBooking(item: Pick<NightStop, "status" | "paymentStatus">): boolean {
  if (item.status === "cancelled" || item.status === "refunded" || item.status === "disputed") return false;
  if (isReservationConfirmed(item.status)) return true;
  return item.paymentStatus === "paid";
}

function easternDate(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Confirmed stops that share one Miami night, earliest reservation first. */
export function myNightPlan(bookings: NightStop[], now = new Date()): { empty: true } | { empty: false; date: string; stops: NightStop[] } {
  const groups = new Map<string, NightStop[]>();
  for (const item of bookings) {
    if (!isMapConfirmedBooking(item)) continue;
    const day = easternDate(item.startsAt);
    if (!day) continue;
    const list = groups.get(day) ?? [];
    list.push(item);
    groups.set(day, list);
  }
  const nights = [...groups.entries()].filter(([, stops]) => stops.length >= 2);
  if (nights.length === 0) return { empty: true };
  nights.sort((a, b) => a[0].localeCompare(b[0]));
  const today = easternDate(now.toISOString()) ?? "";
  const chosen = nights.find(([day]) => day >= today) ?? nights[nights.length - 1];
  const stops = [...chosen[1]].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  return { empty: false, date: chosen[0], stops };
}

/** Pixel fan so overlapping pins can be tapped. The stored coordinate does not change. */
export function clusterFanOffset(index: number, count: number, radius = 36): { x: number; y: number } {
  if (count <= 1 || index < 0) return { x: 0, y: 0 };
  const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
  return { x: Math.round(Math.cos(angle) * radius), y: Math.round(Math.sin(angle) * radius) };
}

/** Group pins that share a verified point. Nothing is moved to a guessed coordinate. */
export function clusterMapPins(pins: MapPin[], precision = 3): Array<{ id: string; latitude: number; longitude: number; pins: MapPin[] }> {
  const groups = new Map<string, MapPin[]>();
  for (const pin of pins) {
    const key = `${pin.latitude.toFixed(precision)},${pin.longitude.toFixed(precision)}`;
    const list = groups.get(key) ?? [];
    list.push(pin);
    groups.set(key, list);
  }
  return [...groups.entries()].map(([id, group]) => ({
    id,
    latitude: group[0].latitude,
    longitude: group[0].longitude,
    pins: group,
  }));
}

export function locationWritePlan(input: {
  eventId: string;
  address: unknown;
  latitude: unknown;
  longitude: unknown;
  verified: unknown;
  includedCopy: unknown;
}): | { ok: true; eventId: string; address: string | null; latitude: number | null; longitude: number | null; verified: boolean; includedCopy: string | null }
  | { ok: false; error: string } {
  const eventId = clean(input.eventId) ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return { ok: false, error: "Choose an experience before saving a location." };
  const address = clean(input.address);
  const latitude = input.latitude == null || input.latitude === "" ? null : finiteCoord(input.latitude);
  const longitude = input.longitude == null || input.longitude === "" ? null : finiteCoord(input.longitude);
  if ((input.latitude != null && input.latitude !== "" && latitude == null) || (input.longitude != null && input.longitude !== "" && longitude == null)) {
    return { ok: false, error: "Enter a latitude and longitude that are already known." };
  }
  if ((latitude == null) !== (longitude == null)) return { ok: false, error: "Enter both latitude and longitude, or leave both blank." };
  if (latitude != null && (latitude < -90 || latitude > 90 || longitude! < -180 || longitude! > 180)) {
    return { ok: false, error: "Those coordinates are outside the valid range." };
  }
  const verified = input.verified === true || input.verified === "true";
  if (verified && (!address || latitude == null || longitude == null)) {
    return { ok: false, error: "A verified location needs the stored address and both coordinates." };
  }
  const included = clean(input.includedCopy);
  if (included && included.length > 2000) return { ok: false, error: "Inclusions are too long." };
  return { ok: true, eventId, address, latitude, longitude, verified, includedCopy: included };
}
