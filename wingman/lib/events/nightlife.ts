import { normalizeTitle, normalizeVenueName } from "@/lib/events/normalize";
import { addCalendarDays, miamiCalendarDate, weekendRange } from "@/lib/events/timezone";

export const DEMAND_LABELS = ["hot", "trending", "popular", "selling_fast"] as const;
export type DemandLabel = (typeof DEMAND_LABELS)[number];

export const DISCOVER_SECTIONS = ["today", "tonight", "tomorrow", "weekend", "upcoming", "hot", "vip", "day", "after"] as const;
export type DiscoverSection = (typeof DISCOVER_SECTIONS)[number];

/** Canonical nightlife rooms. This is a directory, not a popularity score. */
export const NIGHTLIFE_VENUES: Array<{ key: string; name: string; neighborhood: string; tier: 1 | 2; kind: "night" | "day" | "after" }> = [
  { key: "livnightclub", name: "LIV Miami", neighborhood: "Miami Beach", tier: 1, kind: "night" },
  { key: "e11evenmiami", name: "E11EVEN Miami", neighborhood: "Downtown Miami", tier: 1, kind: "night" },
  { key: "clubspace", name: "Club Space", neighborhood: "Downtown Miami", tier: 1, kind: "after" },
  { key: "m2miami", name: "M2 Miami", neighborhood: "Miami Beach", tier: 1, kind: "night" },
  { key: "kikiontheriver", name: "Kiki on the River", neighborhood: "Miami River", tier: 2, kind: "night" },
  { key: "nikkibeach", name: "Nikki Beach", neighborhood: "Miami Beach", tier: 2, kind: "day" },
  { key: "joiabeach", name: "Joia Beach", neighborhood: "Miami Beach", tier: 2, kind: "day" },
  { key: "mayami", name: "Mayami", neighborhood: "Miami Beach", tier: 2, kind: "night" },
  { key: "baoli", name: "Baoli", neighborhood: "Miami Beach", tier: 2, kind: "night" },
  { key: "gekko", name: "Gekko", neighborhood: "Miami Beach", tier: 2, kind: "night" },
  { key: "sexyfish", name: "Sexy Fish", neighborhood: "Miami Beach", tier: 2, kind: "night" },
  { key: "daer", name: "DAER", neighborhood: "Brickell", tier: 2, kind: "night" },
  { key: "factorytown", name: "Factory Town", neighborhood: "Miami", tier: 2, kind: "night" },
];

const VENUE_BY_KEY = new Map(NIGHTLIFE_VENUES.map((venue) => [venue.key, venue]));

const SPECIAL_NIGHT = /\b(afterparty|after party|after-party|official after|yacht|villa party|pool party|day club|dayclub|brunch|art basel|miami music week|music week|formula 1|formula one|\bf1\b|table night)\b/i;

export type DiscoverInput = {
  id: string;
  name: string;
  performer?: string | null;
  venueName: string;
  localDate: string;
  localTimeText: string;
  category?: string | null;
  musicGenre?: string | null;
  eventType?: string | null;
  featured?: boolean;
  featureRank?: number | null;
  bookable?: boolean;
  listingVerified?: boolean;
  demandLabel?: string | null;
  demandSource?: string | null;
  /** True when an authorized official photo is present. */
  hasOfficialPhoto?: boolean;
  /** ISO timestamp of last successful source verification / sync. */
  lastSyncedAt?: string | Date | null;
  neighborhood?: string | null;
  area?: string | null;
};

export function venueKey(name: string): string {
  return normalizeVenueName(name);
}

export function priorityVenue(name: string) {
  return VENUE_BY_KEY.get(venueKey(name)) ?? null;
}

export function demandBadge(label: string | null | undefined, source: string | null | undefined): DemandLabel | null {
  const clean = String(label ?? "").trim().toLowerCase();
  const note = String(source ?? "").trim();
  if (note.length < 8) return null;
  return DEMAND_LABELS.includes(clean as DemandLabel) ? (clean as DemandLabel) : null;
}

function hourOf(timeText: string): number | null {
  const match = timeText.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const mer = match[3]?.toUpperCase();
  if (mer === "PM" && hour < 12) hour += 12;
  if (mer === "AM" && hour === 12) hour = 0;
  return hour;
}

export function isAfterHours(event: Pick<DiscoverInput, "name" | "venueName" | "localTimeText" | "category" | "eventType">): boolean {
  const venue = priorityVenue(event.venueName);
  const text = `${event.name} ${event.category ?? ""} ${event.eventType ?? ""}`;
  if (venue?.kind === "after") return true;
  if (/after\s?-?hours|sunrise|afterparty|after party/i.test(text)) return true;
  const hour = hourOf(event.localTimeText);
  return hour != null && hour < 6 && Boolean(venue);
}

export function isDayParty(event: Pick<DiscoverInput, "name" | "venueName" | "category" | "eventType">): boolean {
  const venue = priorityVenue(event.venueName);
  const text = `${event.name} ${event.category ?? ""} ${event.eventType ?? ""}`;
  if (venue?.kind === "day") return true;
  return /\b(pool party|day club|dayclub|beach club|brunch|day party)\b/i.test(text);
}

export function isVipExperience(event: Pick<DiscoverInput, "name" | "category" | "eventType">): boolean {
  const text = `${event.name} ${event.category ?? ""} ${event.eventType ?? ""}`;
  return /\b(vip|table|yacht|villa|concierge)\b/i.test(text);
}

export function belongsOnDiscover(event: DiscoverInput): boolean {
  if (event.featured) return true;
  if (priorityVenue(event.venueName)) return true;
  const text = `${event.name} ${event.performer ?? ""} ${event.category ?? ""} ${event.eventType ?? ""}`;
  return SPECIAL_NIGHT.test(text);
}

export function discoverDedupeKey(event: Pick<DiscoverInput, "name" | "performer" | "venueName" | "localDate">): string {
  const title = normalizeTitle(event.performer?.trim() || event.name);
  return `${venueKey(event.venueName)}|${title}|${event.localDate}`;
}

export function dedupeDiscoverEvents<T extends DiscoverInput>(events: T[]): T[] {
  const kept = new Map<string, T>();
  for (const event of events) {
    const key = discoverDedupeKey(event);
    const current = kept.get(key);
    if (!current || preferEvent(event, current)) kept.set(key, event);
  }
  return Array.from(kept.values());
}

function preferEvent(next: DiscoverInput, current: DiscoverInput): boolean {
  if (Boolean(next.featured) !== Boolean(current.featured)) return Boolean(next.featured);
  return next.id < current.id;
}

export function discoverScore(event: DiscoverInput, now = new Date()): number {
  const today = miamiCalendarDate(now);
  const venue = priorityVenue(event.venueName);
  let score = 0;
  // Admin-pinned featured always leads — never fabricate popularity.
  if (event.featured) score += 10000 - Math.min(Math.max(event.featureRank ?? 0, 0), 1000);
  // Upcoming date proximity (today first).
  if (event.localDate === today) score += 5000;
  const day = event.localDate >= today ? daysBetween(today, event.localDate) : 30;
  score += Math.max(0, 40 - day);
  // Miami / Miami Beach signal.
  const place = `${event.neighborhood ?? ""} ${event.area ?? ""} ${event.venueName}`.toLowerCase();
  if (/\bmiami beach\b|\bsouth beach\b/.test(place)) score += 350;
  else if (/\bmiami\b|\bbrickell\b|\bwynwood\b|\bdowntown\b/.test(place)) score += 250;
  if (venue?.tier === 1) score += 2000;
  else if (venue?.tier === 2) score += 1200;
  if ((event.performer ?? "").trim().length > 1) score += 400;
  if (event.listingVerified) score += 200;
  if (event.bookable) score += 300;
  if (event.hasOfficialPhoto) score += 220;
  // Real API/operator demand only — demandBadge already requires a source note.
  if (demandBadge(event.demandLabel, event.demandSource)) score += 180;
  // Freshness from last successful sync / verification.
  if (event.lastSyncedAt) {
    const synced = new Date(event.lastSyncedAt).getTime();
    if (Number.isFinite(synced)) {
      const ageHours = Math.max(0, (now.getTime() - synced) / 3_600_000);
      score += Math.max(0, 120 - Math.floor(ageHours));
    }
  }
  if (isVipExperience(event)) score += 150;
  return score;
}

function daysBetween(start: string, end: string): number {
  const [ys, ms, ds] = start.split("-").map(Number);
  const [ye, me, de] = end.split("-").map(Number);
  const a = Date.UTC(ys, ms - 1, ds);
  const b = Date.UTC(ye, me - 1, de);
  return Math.round((b - a) / 86_400_000);
}

export function rankDiscoverEvents<T extends DiscoverInput>(events: T[], now = new Date()): T[] {
  return [...events].sort((a, b) => {
    const score = discoverScore(b, now) - discoverScore(a, now);
    if (score !== 0) return score;
    if (a.localDate !== b.localDate) return a.localDate < b.localDate ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function discoverSections(event: DiscoverInput, now = new Date()): DiscoverSection[] {
  const sections: DiscoverSection[] = [];
  const today = miamiCalendarDate(now);
  const tomorrow = addCalendarDays(today, 1);
  const weekend = weekendRange(now);
  if (event.localDate === today) {
    sections.push("today");
    sections.push("tonight");
  }
  if (event.localDate === tomorrow) sections.push("tomorrow");
  if (event.featured || priorityVenue(event.venueName)) sections.push("hot");
  if (event.localDate >= weekend.start && event.localDate <= weekend.end) sections.push("weekend");
  if (event.localDate > tomorrow) sections.push("upcoming");
  if (isVipExperience(event)) sections.push("vip");
  if (isDayParty(event)) sections.push("day");
  if (isAfterHours(event)) sections.push("after");
  return sections;
}
