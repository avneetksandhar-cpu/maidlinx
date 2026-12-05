export type PlaceHint = { name: string; category: string };

export type AgreedExperienceSlug = "nightclub" | "dinner" | "yacht";

const PLACE_SLUG: Record<string, AgreedExperienceSlug> = {
  yacht: "yacht",
  dining: "dinner",
  nightlife: "nightclub",
  beach_clubs: "nightclub",
  rooftops: "nightclub",
  // Concert / Music nights book the nightlife Wingman experience fare ($500),
  // not concert admission — same approved mapping as rooftops → nightclub.
  live_music: "nightclub",
  concerts: "nightclub",
  music: "nightclub",
  nightclub: "nightclub",
  dinner: "dinner",
};

function slugFromLabel(value: string | null | undefined): AgreedExperienceSlug | null {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return null;
  if (PLACE_SLUG[text]) return PLACE_SLUG[text];
  if (/\byacht\b/.test(text)) return "yacht";
  if (/\bdining\b|\bdinner\b|\brestaurant\b/.test(text)) return "dinner";
  if (
    /\bnightlife\b|\bnightclubs?\b|\bnight clubs?\b|\brooftops?\b|\bbeach clubs?\b|\bmusic\b|\bconcerts?\b|\blive.?music\b|\bfestival\b/.test(
      text,
    )
  ) {
    return "nightclub";
  }
  return null;
}

function firstSlug(values: Array<string | null | undefined>): AgreedExperienceSlug | null {
  for (const value of values) {
    const slug = slugFromLabel(value);
    if (slug) return slug;
  }
  return null;
}

/**
 * One experience from the listing's own category.
 * Anything unmatched stays null so checkout cannot invent a fare.
 */
export function experienceSlugForNight(input: {
  venue?: string | null;
  title?: string | null;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
  places?: PlaceHint[];
}): AgreedExperienceSlug | null {
  const fromPlace = slugFromLabel(input.placeCategory);
  if (fromPlace) return fromPlace;

  const venue = (input.venue ?? "").trim().toLowerCase();
  const place = (input.places ?? [])
    .filter((row) => {
      const name = row.name.trim().toLowerCase();
      if (name.length < 2 || venue.length < 2) return false;
      if (name === venue) return true;
      const [shorter, longer] = name.length <= venue.length ? [name, venue] : [venue, name];
      return longer.startsWith(`${shorter} `);
    })
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (place) {
    const fromHint = slugFromLabel(place.category);
    if (fromHint) return fromHint;
  }

  const fromCategory = firstSlug([input.category, input.eventType]);
  if (fromCategory) return fromCategory;

  const fromName = firstSlug([input.venue, input.title]);
  if (fromName) return fromName;

  const hinted = new Set<AgreedExperienceSlug>();
  for (const hint of input.places ?? []) {
    const slug = firstSlug([hint.category, hint.name]);
    if (slug) hinted.add(slug);
  }
  if (hinted.size === 1) return [...hinted][0];
  return null;
}

/** Yacht departures are Friday, Saturday, or Sunday at 3:00 PM Eastern. */
export function yachtDepartureAllowed(startsAt: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(startsAt);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return (weekday === "Fri" || weekday === "Sat" || weekday === "Sun") && hour === 15 && minute === 0;
}

/**
 * Customer CTA gate for Wingman experience checkout.
 * Admin RESERVABLE, verified bookable offer, or priced published discovery (wingmanAvailable).
 * Never a fake venue reservation request.
 */
export function nightAcceptsCheckout(input: {
  reservationStatus?: string | null;
  bookable?: boolean;
  wingmanAvailable?: boolean;
  bookingStatus?: string | null;
  canBook?: boolean;
}): boolean {
  if (input.bookingStatus === "CANCELLED") return false;
  if (input.reservationStatus === "RESERVABLE") return true;
  if (input.canBook === true || input.wingmanAvailable === true) return true;
  if (input.bookingStatus === "VERIFIED_AVAILABLE") return input.bookable === true;
  return input.bookable === true;
}

/** A stored reservable night or a stored bookable offer. Discovery is not a slot. */
export function checkoutSlotExists(input: {
  reservationStatus?: string | null;
  bookableOffer?: boolean;
}): boolean {
  return input.reservationStatus === "RESERVABLE" || input.bookableOffer === true;
}
