import { CATEGORY_SEED_DEFAULTS } from "@/lib/catalog/pricing";
import { formatInTimeZone } from "@/lib/events/timezone";

const ZONE = "America/New_York";

export type PhoneEventStatus = "Published" | "Draft" | "Archived";

export function phoneEventStatus(event: {
  discovery_status?: unknown;
  hidden_at?: unknown;
  archived?: unknown;
}): PhoneEventStatus {
  if (event.hidden_at || event.archived === true) return "Archived";
  const status = String(event.discovery_status ?? "");
  if (status === "cancelled" || status === "expired") return "Archived";
  if (status === "discovery_ready" || status === "bookable") return "Published";
  return "Draft";
}

export function miamiDay(value: Date): string {
  return formatInTimeZone(value, ZONE).date;
}

export function isoDateOnly(value: unknown): string {
  const raw = String(value ?? "");
  const match = raw.match(/\d{4}-\d{2}-\d{2}/);
  return match?.[0] ?? "";
}

/** Upcoming means the Miami calendar day is today or later, and the listing is not archived. */
export function isPhoneUpcoming(
  event: {
    starts_at?: unknown;
    local_date?: unknown;
    discovery_status?: unknown;
    hidden_at?: unknown;
    archived?: unknown;
  },
  now = new Date(),
): boolean {
  if (phoneEventStatus(event) === "Archived") return false;
  const today = miamiDay(now);
  if (event.starts_at) {
    const start = new Date(String(event.starts_at));
    if (!Number.isNaN(start.getTime())) return miamiDay(start) >= today;
  }
  const local = isoDateOnly(event.local_date);
  return Boolean(local) && local >= today;
}

/**
 * Calendar day the admin should see. A late Miami night is the next UTC day inside
 * `starts_at`; reading that UTC date rolls Tonight onto the following Miami date.
 */
export function listingMiamiDate(startsAt: unknown, localDate?: unknown): string {
  if (startsAt != null && String(startsAt).trim()) {
    const start = new Date(String(startsAt));
    if (!Number.isNaN(start.getTime())) return miamiDay(start);
  }
  return isoDateOnly(localDate);
}

/** "Dec 5 · 11:00 PM" in Miami. */
export function miamiCardWhen(iso: unknown, fallbackDate?: unknown, fallbackTime?: unknown): string {
  if (iso) {
    const date = new Date(String(iso));
    if (!Number.isNaN(date.getTime())) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: ZONE,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).formatToParts(date);
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      return `${get("month")} ${get("day")} · ${get("hour")}:${get("minute")} ${get("dayPeriod")}`;
    }
  }
  const day = isoDateOnly(fallbackDate);
  const time = String(fallbackTime ?? "").trim();
  if (!day) return time || "Time TBD";
  const [year, month, date] = day.split("-").map(Number);
  const label = new Date(Date.UTC(year, month - 1, date)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return time ? `${label} · ${formatClockLabel(time)}` : label;
}

/** "Nov 27, 10 PM" in Miami. */
export function miamiWhenLabel(iso: unknown, fallbackDate?: unknown, fallbackTime?: unknown): string {
  if (iso) {
    const date = new Date(String(iso));
    if (!Number.isNaN(date.getTime())) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: ZONE,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).formatToParts(date);
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      const minute = get("minute");
      const clock = minute === "00" ? `${get("hour")} ${get("dayPeriod")}` : `${get("hour")}:${minute} ${get("dayPeriod")}`;
      return `${get("month")} ${get("day")}, ${clock}`;
    }
  }
  const day = isoDateOnly(fallbackDate);
  const time = String(fallbackTime ?? "").trim();
  if (day && time) {
    const [year, month, date] = day.split("-").map(Number);
    const label = new Date(Date.UTC(year, month - 1, date)).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    return `${label}, ${time}`;
  }
  return time || day || "Time TBD";
}

export function formatClockLabel(value: string): string {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) return value;
  const hour24 = Number(match[1]);
  const minute = match[2];
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return minute === "00" ? `${hour12}:00 ${suffix}` : `${hour12}:${minute} ${suffix}`;
}

export function miamiTimeOptions(current?: string): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  for (let hour = 0; hour < 24; hour += 1) {
    for (const minute of [0, 30]) {
      const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      options.push({ value, label: formatClockLabel(value) });
    }
  }
  if (current && /^\d{2}:\d{2}$/.test(current) && !options.some((option) => option.value === current)) {
    options.push({ value: current, label: formatClockLabel(current) });
    options.sort((a, b) => a.value.localeCompare(b.value));
  }
  return options;
}

export function seedPrice(category: string): { dollars: string; priceType: string; maxGuests: string } {
  if (category === "dinner") {
    return {
      dollars: String((CATEGORY_SEED_DEFAULTS.dinner.priceCents ?? 45_000) / 100),
      priceType: "per_booking",
      maxGuests: "2",
    };
  }
  if (category === "yacht" || category === "nightclub") {
    const cents = CATEGORY_SEED_DEFAULTS[category].priceCents;
    return { dollars: cents != null ? String(cents / 100) : "", priceType: "per_person", maxGuests: "2" };
  }
  return { dollars: "", priceType: "", maxGuests: "2" };
}

export function priceSummary(dollars: string, priceType: string): string {
  const amount = dollars.trim();
  if (!amount) return "Category default";
  const unit = priceType === "per_person" ? "per person" : priceType === "per_booking" ? "per booking" : "category price";
  return `$${amount} ${unit}`;
}

export function displayCategoryFor(experience: string): string {
  if (experience === "dinner") return "Dinner";
  if (experience === "yacht") return "Yacht";
  if (experience === "nightclub") return "Nightlife";
  if (experience === "pool_party") return "Pool Party";
  return "Nightlife";
}

export const SERIF = {
  fontFamily: '"Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif',
} as const;
