export const LANGUAGES = [
  { code: "es", name: "Spanish", stripe: "es" },
  { code: "en", name: "English", stripe: "en" },
  { code: "ru", name: "Russian", stripe: "en" },
  { code: "fr", name: "French", stripe: "fr" },
] as const;

export const CURRENCIES = ["USD"] as const;

export const VISIT_FROM = [
  { code: "CA", label: "Canada" },
  { code: "GB", label: "United Kingdom" },
  { code: "BR", label: "Brazil" },
  { code: "MX", label: "Mexico" },
  { code: "FR", label: "France" },
  { code: "DE", label: "Germany" },
  { code: "AU", label: "Australia" },
  { code: "US", label: "United States" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];
export type CurrencyCode = (typeof CURRENCIES)[number];

const KEY = "wm_region_v1";

export type RegionChoice = {
  language: LanguageCode;
  currency: CurrencyCode;
  country: string;
};

const DEFAULT: RegionChoice = { language: "en", currency: "USD", country: "" };

export function readRegion(): RegionChoice {
  if (typeof window === "undefined") return DEFAULT;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? "") as Partial<RegionChoice>;
    const language = LANGUAGES.some((item) => item.code === parsed.language) ? parsed.language! : "en";
    const currency = CURRENCIES.includes(parsed.currency as CurrencyCode) ? (parsed.currency as CurrencyCode) : "USD";
    return { language, currency, country: typeof parsed.country === "string" ? parsed.country : "" };
  } catch {
    return DEFAULT;
  }
}

export function writeRegion(next: RegionChoice) {
  window.localStorage.setItem(KEY, JSON.stringify(next));
  document.cookie = `wm_locale=${next.language}; path=/; max-age=31536000; samesite=lax`;
  document.cookie = `wm_currency=${next.currency}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new Event("wm-region"));
}

export function stripeLocale(language: string) {
  return LANGUAGES.find((item) => item.code === language)?.stripe ?? "en";
}

const COPY: Record<string, { headline: string; cta: string; requestTitle: string; continue: string }> = {
  en: {
    headline: "Miami is better when you know someone.",
    cta: "Plan my night",
    requestTitle: "What kind of Miami do you want?",
    continue: "Continue",
  },
  es: {
    headline: "Miami es mejor cuando conoces a alguien.",
    cta: "Planear mi noche",
    requestTitle: "¿Qué tipo de Miami quieres vivir?",
    continue: "Continuar",
  },
  fr: {
    headline: "Miami est meilleur quand on connaît quelqu’un.",
    cta: "Préparer ma soirée",
    requestTitle: "Quel Miami voulez-vous ?",
    continue: "Continuer",
  },
  ru: {
    headline: "Майами лучше, когда есть свой человек.",
    cta: "Спланировать вечер",
    requestTitle: "Какой Майами вам нужен?",
    continue: "Продолжить",
  },
};

export function copy(language: string) {
  return COPY[language] ?? COPY.en;
}

export function vibeOrder(country: string, titles: string[]) {
  const first =
    country === "GB" ? ["First Time", "Luxury", "Group Night", "Big Night", "Surprise Me"]
    : country === "BR" ? ["Group Night", "Big Night", "Luxury", "First Time", "Surprise Me"]
    : country === "CA" ? ["First Time", "Luxury", "Big Night", "Group Night", "Surprise Me"]
    : titles;
  return [...titles].sort((a, b) => {
    const ai = first.indexOf(a);
    const bi = first.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

export function formatLongDate(value: string, language: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language, { day: "numeric", month: "long", timeZone: "America/New_York" }).format(date);
}
