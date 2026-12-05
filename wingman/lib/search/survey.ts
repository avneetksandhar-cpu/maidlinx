import { fixedPartySize } from "@/lib/catalog/party-size";

export const SURVEY_KEY = "wm_search_survey_v1";

/** Guided search experience chips — Dinner / Nightclub / Yacht (+ Dinner+Party). Lounge removed (use Nightclub + rooftop prefs). */
export const EXPERIENCE_OPTIONS = [
  { id: "nightclub", title: "Nightclub", detail: "Just party", categories: ["nightlife"] },
  { id: "dinner", title: "Dinner", detail: "Eat & socialize", categories: ["dining"] },
  { id: "dinner_party", title: "Dinner + Party", detail: "Eat and then go to a club", categories: ["dining", "nightlife"] },
  { id: "yacht", title: "Yacht", detail: "On the water", categories: ["yacht"] },
  { id: "pool_party", title: "Pool Party", detail: "Daytime party", categories: ["pool_party"] },
] as const;

export type ExperienceIntent = (typeof EXPERIENCE_OPTIONS)[number]["id"];

/** Legacy lounge answers still match rooftops/beach clubs if present in saved survey. */
const EXPERIENCE_CATEGORIES: Record<string, readonly string[]> = {
  nightclub: ["nightlife"],
  dinner: ["dining"],
  dinner_party: ["dining", "nightlife"],
  yacht: ["yacht"],
  pool_party: ["pool_party"],
  lounge: ["nightlife", "rooftops", "beach_clubs"],
};

/** Booking party is max me + plus-one (USER_PARTY_MAX = 2). "A plus one" = party of 2. */
export const GROUP_OPTIONS = [
  { id: "1", label: "Just me" },
  { id: "2", label: "A plus one" },
] as const;

/** Gender is collected for the plus-one only (matches booking `groupComposition`). */
export const PLUS_ONE_GENDER_OPTIONS = [
  { id: "woman", label: "Woman" },
  { id: "man", label: "Man" },
] as const;

export type PlusOneGender = (typeof PLUS_ONE_GENDER_OPTIONS)[number]["id"];

/** Active options are 1|2; "3-5"|"6+" remain only for normalizing old localStorage surveys. */
export type GroupSize = (typeof GROUP_OPTIONS)[number]["id"] | "3-5" | "6+";

export const AREA_OPTIONS = [
  "Miami Beach",
  "South Beach",
  "Brickell",
  "Downtown Miami",
  "Wynwood",
  "Design District",
  "Other / Anywhere",
] as const;

export const TIME_OPTIONS = [
  { id: "anytime", label: "Anytime" },
  { id: "evening", label: "Evening" },
  { id: "late", label: "Late night" },
  { id: "after_hours", label: "After hours" },
] as const;

export type SurveyTime = (typeof TIME_OPTIONS)[number]["id"];

export type SurveyAnswers = {
  /** Includes legacy "lounge" from older saved surveys. */
  experienceType: ExperienceIntent | "lounge" | "";
  music: string[];
  groupSize: GroupSize | "";
  groupCount: number | null;
  /** Plus-one's gender; only meaningful when groupSize is "2". */
  plusOneGender: PlusOneGender | "";
  when: "tonight" | "tomorrow" | "date" | "everyday" | "";
  date: string;
  time: SurveyTime;
  neighborhood: string[];
  preferences: string[];
  specificVenue: string;
};

export const EMPTY_SURVEY: SurveyAnswers = {
  experienceType: "",
  music: [],
  groupSize: "",
  groupCount: null,
  plusOneGender: "",
  when: "",
  date: "",
  time: "anytime",
  neighborhood: [],
  preferences: [],
  specificVenue: "",
};

export type SurveyListing = {
  kind: "event" | "place";
  id: string;
  title: string;
  venue: string;
  href: string;
  categoryLabel: string;
  categories: string[];
  neighborhood: string | null;
  music: string | null;
  whenLabel: string | null;
  date: string | null;
  timeText: string | null;
  image: string | null;
};

const MUSIC_HINTS: Record<string, RegExp> = {
  "Hip Hop": /hip[\s-]?hop|\brap\b/,
  "Afro House": /afro/,
  House: /\bhouse\b/,
  Latin: /latin|reggaeton|salsa/,
  "R&B": /r\s*&\s*b|r&b|\brnb\b|rhythm and blues/,
  "Open Format": /open format|open-format/,
  Techno: /techno/,
  Reggae: /reggae|dancehall/,
};

export function miamiToday(now = new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

export function addIsoDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function surveyDate(answers: Pick<SurveyAnswers, "when" | "date">, today: string) {
  if (answers.when === "everyday") return null;
  if (answers.when === "tonight") return today;
  if (answers.when === "tomorrow") return addIsoDays(today, 1);
  if (answers.when === "date" && /^\d{4}-\d{2}-\d{2}$/.test(answers.date)) return answers.date;
  return null;
}

export function whenReady(answers: Pick<SurveyAnswers, "when" | "date">, today: string) {
  if (answers.when === "everyday") return true;
  return Boolean(surveyDate(answers, today));
}

function oneArea(selected: string, value: string): boolean {
  const hay = value.toLowerCase();
  if (selected === "Downtown Miami") return hay.includes("downtown");
  if (selected === "Miami Beach") return hay.includes("miami beach");
  if (selected === "South Beach") return hay.includes("south beach");
  return hay.includes(selected.toLowerCase());
}

function areaHits(selected: string[], value: string | null): boolean | null {
  if (selected.length === 0 || selected.includes("Other / Anywhere")) return true;
  if (!value?.trim()) return null;
  return selected.some((area) => oneArea(area, value));
}

function musicHits(selected: string[], genre: string | null): boolean | null {
  const wanted = selected.filter((item) => item !== "Other");
  if (wanted.length === 0) return true;
  if (!genre?.trim()) return null;
  const hay = genre.toLowerCase();
  return wanted.some((item) => MUSIC_HINTS[item]?.test(hay));
}

function hourFromText(value: string | null) {
  if (!value) return null;
  const match = value.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const mer = match[3]?.toLowerCase();
  if (mer === "pm" && hour < 12) hour += 12;
  if (mer === "am" && hour === 12) hour = 0;
  if (!mer && hour <= 7) hour += 12;
  return hour;
}

function timeHits(selected: SurveyTime, timeText: string | null) {
  if (selected === "anytime") return true;
  const hour = hourFromText(timeText);
  if (selected === "after_hours") {
    if (hour == null) return false;
    return hour < 8;
  }
  if (hour == null) return true;
  if (selected === "evening") return hour < 22;
  return hour >= 22;
}

function typeHits(intent: string, categories: string[]) {
  const wanted = EXPERIENCE_CATEGORIES[intent];
  if (!wanted) return false;
  return categories.some((category) => wanted.includes(category));
}

export function matchSurvey(answers: SurveyAnswers, listings: SurveyListing[], today = miamiToday()) {
  const date = surveyDate(answers, today);
  const venueNeedle = answers.specificVenue.trim().toLowerCase();
  const exact: SurveyListing[] = [];
  const recommended: SurveyListing[] = [];

  for (const item of listings) {
    if (!typeHits(answers.experienceType, item.categories)) continue;
    const venueOk = !venueNeedle || `${item.title} ${item.venue}`.toLowerCase().includes(venueNeedle);
    const area = areaHits(answers.neighborhood, item.neighborhood);
    const music = musicHits(answers.music, item.music);
    const onDate =
      item.kind === "event" &&
      item.date != null &&
      item.date >= today &&
      (answers.when === "everyday" || answers.when === "" ? true : date != null && item.date === date);
    const timed = item.kind === "place" || timeHits(answers.time, item.timeText);
    const exactHit = onDate && venueOk && area === true && music === true && timed;
    if (exactHit) exact.push(item);
    else recommended.push(item);
  }

  recommended.sort((a, b) => {
    const aVenue = venueNeedle && `${a.title} ${a.venue}`.toLowerCase().includes(venueNeedle) ? 0 : 1;
    const bVenue = venueNeedle && `${b.title} ${b.venue}`.toLowerCase().includes(venueNeedle) ? 0 : 1;
    const aDate = a.date && date && a.date === date ? 0 : 1;
    const bDate = b.date && date && b.date === date ? 0 : 1;
    return aVenue - bVenue || aDate - bDate || (a.date ?? "9").localeCompare(b.date ?? "9");
  });

  return {
    exact,
    recommended: recommended.slice(0, 12),
    relaxed: exact.length === 0,
  };
}

export function groupLabel(answers: Pick<SurveyAnswers, "groupSize" | "groupCount"> & { plusOneGender?: string }): string {
  const base = GROUP_OPTIONS.find((item) => item.id === answers.groupSize)?.label ?? "—";
  if (answers.groupSize !== "2") return base;
  const gender = PLUS_ONE_GENDER_OPTIONS.find((item) => item.id === answers.plusOneGender)?.label;
  return gender ? `${base} (${gender.toLowerCase()})` : base;
}

/** Just me, or a plus one with their gender chosen — legacy 3–5 / 6+ must re-pick. Dinner, yacht, and nightclub are already a fixed party size. */
export function groupCountReady(
  answers: Pick<SurveyAnswers, "groupSize" | "groupCount"> & { plusOneGender?: string; experienceType?: string },
): boolean {
  if (fixedPartySize(answers.experienceType) != null) return true;
  if (answers.groupSize === "1") return true;
  return answers.groupSize === "2" && (answers.plusOneGender === "man" || answers.plusOneGender === "woman");
}

export function formatSurveyDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
