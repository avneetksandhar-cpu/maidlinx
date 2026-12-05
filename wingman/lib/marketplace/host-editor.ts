function list(value: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(value) ? value.join(",") : String(value ?? "");
  const seen = new Set<string>();
  const items: string[] = [];
  for (const part of raw.split(",")) {
    const item = part.trim().replace(/\s+/g, " ").slice(0, 40);
    const key = item.toLowerCase();
    if (item.length < 2 || seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    if (items.length === 8) break;
  }
  return items;
}

const US_STATES = new Set([
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD",
  "MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
  "SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC",
]);

export function parseWingmanEditor(input: {
  displayName?: string;
  biography?: string;
  languages?: string | string[];
  specialties?: string | string[];
  city?: string;
  state?: string;
  region?: string;
  areas?: string | string[];
}):
  | {
      ok: true;
      displayName: string;
      biography: string;
      languages: string[];
      specialties: string[];
      city: string;
      state: string;
      areas: string[];
    }
  | { ok: false; error: string; field: "displayName" | "state" } {
  const displayName = String(input.displayName ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (displayName.length < 2) return { ok: false, error: "Enter the name customers should see.", field: "displayName" };
  const biography = String(input.biography ?? "").trim().replace(/\s+/g, " ").slice(0, 400);
  const city = String(input.city ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const state = String(input.state ?? input.region ?? "").trim().toUpperCase();
  if (state && !US_STATES.has(state)) {
    return { ok: false, error: "Choose a valid US state.", field: "state" };
  }
  return {
    ok: true,
    displayName,
    biography,
    languages: list(input.languages),
    specialties: list(input.specialties),
    city,
    state,
    areas: list(input.areas),
  };
}

export function ownsProfile(sessionUserId: string, rowUserId: string) {
  return sessionUserId.length > 0 && sessionUserId === rowUserId;
}

export const WINGMAN_LANGUAGE_OPTIONS = [
  "English",
  "Spanish",
  "Portuguese",
  "French",
  "Italian",
  "Haitian Creole",
  "Mandarin",
  "Russian",
] as const;

export const US_STATE_OPTIONS = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD",
  "MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
  "SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC",
] as const;
