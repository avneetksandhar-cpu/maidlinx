export type BookingAnswer = { label: string; value: string };

/**
 * Customer-safe fields from the stored night_plan JSON.
 * Allowlist only: never expose platformTakeCents, offerId, or internal flags.
 */
const FIELDS: Array<{ key: string; label: string }> = [
  { key: "drinkOption", label: "Drink option" },
  { key: "groupComposition", label: "Plus-one" },
  { key: "vibe", label: "Vibe" },
  { key: "budget", label: "Budget" },
  { key: "spendBand", label: "Spend" },
  { key: "music", label: "Music" },
  { key: "goal", label: "Goal" },
  { key: "note", label: "Note for your Wingman" },
  { key: "backup", label: "Backup plan" },
];

function parsePlan(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return parsePlan(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function display(value: unknown): string | null {
  if (typeof value === "string") {
    const text = value.trim();
    return text ? text.replaceAll("_", " ").slice(0, 400) : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(display).filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(", ") : null;
  }
  return null;
}

export function customerNightPlanAnswers(plan: unknown): BookingAnswer[] {
  const source = parsePlan(plan);
  // Some plans nest the survey under `answers`.
  const nested = parsePlan(source.answers);
  const merged: Record<string, unknown> = { ...nested, ...source };
  const out: BookingAnswer[] = [];
  for (const field of FIELDS) {
    const value = display(merged[field.key]);
    if (value) out.push({ label: field.label, value });
  }
  return out;
}
