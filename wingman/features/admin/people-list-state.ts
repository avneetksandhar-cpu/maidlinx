export type PeopleListMemory = {
  q: string;
  filter: string;
  page: number;
  scroll: number;
};

const PREFIX = "wm-people:";

export function readListMemory(key: string): PeopleListMemory | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PeopleListMemory>;
    if (typeof parsed.q !== "string" || typeof parsed.filter !== "string") return null;
    return {
      q: parsed.q,
      filter: parsed.filter,
      page: Number.isFinite(parsed.page) && (parsed.page ?? 0) > 0 ? Math.floor(parsed.page as number) : 1,
      scroll: Number.isFinite(parsed.scroll) && (parsed.scroll ?? 0) >= 0 ? Math.floor(parsed.scroll as number) : 0,
    };
  } catch {
    return null;
  }
}

export function writeListMemory(key: string, value: PeopleListMemory) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* Private mode can reject storage. The directory still works. */
  }
}
