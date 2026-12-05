import { isAuthorizedTicketmasterImageUrl } from "@/lib/events/ticketmaster-filter";
import { ATMOSPHERE_PHOTOS } from "@/lib/photos/atmosphere";
import { LICENSED_VENUE_SRCS, photoForVenue } from "@/lib/photos/venues";

/** Public bucket name only — do not import server storage (node:crypto / service role). */
const VENUE_PHOTOS_BUCKET = "venue-photos";

// Daytime or exterior photos that actually show that building.
const CLEAR_VENUE = LICENSED_VENUE_SRCS;

// Previously rejected. Not a verified photo of that building.
const BLOCKED_VENUE = new Set([
  "/photos/venues/liv.jpg",
  "/photos/venues/e11even.jpg",
  "/experiences/liv.jpg",
]);

const ATMOSPHERE_SRCS = new Set<string>(ATMOSPHERE_PHOTOS.map((photo) => photo.src));

const STOCK_HOSTS = ["images.unsplash.com", "unsplash.com", "images.pexels.com", "www.pexels.com", "pexels.com"];

const BLOCKED_REMOTE_HOSTS = [
  ...STOCK_HOSTS,
  "googleusercontent.com",
  "gstatic.com",
  "fbcdn.net",
  "cdninstagram.com",
  "instagram.com",
  "facebook.com",
  "tiktokcdn.com",
  "pinimg.com",
];

function authenticCredit(credit: string | null | undefined): string | null {
  const text = String(credit ?? "").trim();
  if (!text) return null;
  if (/atmosphere|not a photo|not this venue/i.test(text)) return null;
  return text;
}

function isStockUrl(src: string): boolean {
  try {
    const host = new URL(src).hostname.toLowerCase();
    return STOCK_HOSTS.some((item) => host === item || host.endsWith(`.${item}`));
  } catch {
    return false;
  }
}

function isRejectedFile(src: string): boolean {
  const path = src.split("?")[0]?.toLowerCase() ?? "";
  return BLOCKED_VENUE.has(path) || path.endsWith("/liv.jpg") || path.endsWith("/e11even.jpg");
}

function isHttpUrl(src: string): boolean {
  try {
    const parsed = new URL(src);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Operator-approved venue/event files hosted in Supabase Storage (public venue-photos bucket). */
export function isAuthorizedSupabaseVenuePhotoUrl(src: string): boolean {
  try {
    const parsed = new URL(src);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
    if (!parsed.hostname.endsWith(".supabase.co")) return false;
    return parsed.pathname.includes(`/storage/v1/object/public/${VENUE_PHOTOS_BUCKET}/`);
  } catch {
    return false;
  }
}

/** This event's own file an admin uploaded. Not a venue substitute. */
function isAdminEventFile(src: string): boolean {
  const path = src.split("?")[0] ?? "";
  if (isRejectedFile(path)) return false;
  return /^\/photos\/events\/[0-9a-f-]{36}(?:\/[0-9]{10,16})?\.(jpe?g|png|webp)$/i.test(path);
}

/** Operator-approved venue hero from local disk or Supabase Storage CDN. */
function isAdminVenueHero(src: string): boolean {
  const path = src.split("?")[0] ?? "";
  if (isRejectedFile(path)) return false;
  if (/^\/photos\/venues\/[a-z0-9/_-]+\.(jpe?g|png|webp)$/i.test(path)) return true;
  if (!isHttpUrl(src) || isStockUrl(src)) return false;
  try {
    const parsed = new URL(src);
    return /\/storage\/v1\/object\/public\/venue-photos\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

/** Local licensed venue still under /photos/venues (never liv.jpg / e11even.jpg). */
function isLocalVenueFile(src: string): boolean {
  const path = src.split("?")[0] ?? "";
  if (isRejectedFile(path)) return false;
  return /^\/photos\/venues\/[a-z0-9._-]+\.(jpe?g|png|webp)$/i.test(path);
}

/**
 * A provider image may be stored only when that event's payload included an
 * http(s) URL on a Ticketmaster image host. Shared category art is not that photo.
 */
export function providerImageToStore(url: string | null | undefined): string | null {
  const raw = String(url ?? "").trim();
  if (!raw || !isHttpUrl(raw) || isRejectedFile(raw) || isStockUrl(raw) || isSharedTicketmasterCategoryArt(raw)) return null;
  return isAuthorizedTicketmasterImageUrl(raw) ? raw : null;
}

/** Admin-approved art stays put. A provider URL is not an admin approval. */
export function isAdminApprovedImage(input: {
  imageUrl?: string | null;
  imageUsageVerified?: boolean | null;
}): boolean {
  const src = String(input.imageUrl ?? "").trim();
  if (!src || input.imageUsageVerified !== true || isRejectedFile(src)) return false;
  if (providerImageToStore(src)) return false;
  return true;
}

export function decideSyncedImage(
  existing: { imageUrl?: string | null; imageUsageVerified?: boolean | null; imageAttribution?: string | null },
  incoming: { imageUrl?: string | null; imageAttribution?: string | null },
): { imageUrl: string | null; imageUsageVerified: boolean; imageAttribution: string | null } {
  if (isAdminApprovedImage(existing)) {
    return {
      imageUrl: String(existing.imageUrl).trim(),
      imageUsageVerified: true,
      imageAttribution: existing.imageAttribution ?? null,
    };
  }
  const provider = providerImageToStore(incoming.imageUrl);
  if (!provider) return { imageUrl: null, imageUsageVerified: false, imageAttribution: null };
  const credit = String(incoming.imageAttribution ?? "").trim();
  return { imageUrl: provider, imageUsageVerified: true, imageAttribution: credit || "Ticketmaster" };
}

/** Last check before an <img> tag. Rejects empty, blocked, stock, data URLs, and unlicensed hosts. */
export function safeCardImageSrc(src: string | null | undefined): string | null {
  const raw = String(src ?? "").trim();
  if (
    !raw ||
    raw.startsWith("data:") ||
    isRejectedFile(raw) ||
    ATMOSPHERE_SRCS.has(raw) ||
    isStockUrl(raw) ||
    isSharedTicketmasterCategoryArt(raw)
  ) {
    return null;
  }
  if (raw.startsWith("/")) {
    if (raw.startsWith("//")) return null;
    // Local files the app already hosts. liv.jpg and e11even.jpg are rejected above.
    // Event cards still only receive a licensed source from listingGallery.
    if (CLEAR_VENUE.has(raw) || isAdminEventFile(raw) || isAdminVenueHero(raw) || raw.startsWith("/photos/")) return raw;
    return null;
  }
  if (isAuthorizedSupabaseVenuePhotoUrl(raw) || isAdminVenueHero(raw)) return raw;
  if (isDisplayableRemotePhoto(raw)) return raw;
  return null;
}

/** Ticketmaster shared category art is not that event's own image. */
function isSharedTicketmasterCategoryArt(src: string): boolean {
  return src.includes("/dam/c/");
}

function blockedRemoteHost(src: string): boolean {
  try {
    const host = new URL(src).hostname.toLowerCase();
    return BLOCKED_REMOTE_HOSTS.some((item) => host === item || host.endsWith(`.${item}`));
  } catch {
    return true;
  }
}

/** A verified https photo that is not stock, a logo file, or shared Ticketmaster category art. */
export function isDisplayableRemotePhoto(src: string): boolean {
  if (!isHttpUrl(src) || isStockUrl(src) || isRejectedFile(src) || isSharedTicketmasterCategoryArt(src)) return false;
  if (blockedRemoteHost(src)) return false;
  const path = src.split("?")[0]?.toLowerCase() ?? "";
  if (path.endsWith(".svg") || /\/(logo|favicon|wordmark|sprite)[^/]*\.(png|jpe?g|webp|gif|svg)$/i.test(path)) return false;
  return true;
}

/**
 * That event's own art, or the licensed photo of this exact building.
 * Another venue's file does not qualify.
 */
function licensedEventImage(src: string, venue: string): boolean {
  const raw = src.trim();
  if (!raw || raw.startsWith("data:") || ATMOSPHERE_SRCS.has(raw) || isRejectedFile(raw) || isStockUrl(raw)) return false;
  if (isAdminEventFile(raw)) return true;
  if (CLEAR_VENUE.has(raw)) return photoForVenue(venue)?.src === raw;
  if (isLocalVenueFile(raw)) return photoForVenue(venue)?.src === raw;
  if (raw.startsWith("/")) return false;
  if (isAuthorizedSupabaseVenuePhotoUrl(raw)) return true;
  return isDisplayableRemotePhoto(raw);
}

/**
 * Dashboard cover upload for this venue only.
 * The file is stored as venues/{venueId}.jpg|png|webp (local /photos or the venue-photos bucket).
 * Logo and gallery slots, another venue's object, stock, and the old shared pool do not qualify.
 */
export function dashboardVenuePhoto(src: string | null | undefined, venueId: string | null | undefined): string | null {
  const raw = authorizedVenuePhotoSrc(src);
  const id = String(venueId ?? "").trim().toLowerCase();
  if (!raw || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const path = (raw.split(/[?#]/)[0] ?? "").toLowerCase();
  if (path.includes(`/venues/${id}.`) || path.includes(`/venues/${id}/`)) {
    return /\.(jpe?g|png|webp)$/.test(path) ? raw : null;
  }
  const file = path.slice(path.lastIndexOf("/") + 1);
  const stem = file.replace(/\.(jpe?g|png|webp)$/, "");
  if (stem !== id) return null;
  return raw;
}

/** Operator-cleared hero for this venue (local /photos or Supabase venue-photos). */
export function authorizedVenuePhotoSrc(src: string | null | undefined): string | null {
  const raw = String(src ?? "").trim();
  if (!raw || raw.startsWith("data:") || ATMOSPHERE_SRCS.has(raw) || isRejectedFile(raw) || isStockUrl(raw)) return null;
  if (CLEAR_VENUE.has(raw) || isAdminVenueHero(raw) || isAuthorizedSupabaseVenuePhotoUrl(raw)) return raw;
  return null;
}

function authorizedVenuePhoto(src: string | null | undefined): string | null {
  return authorizedVenuePhotoSrc(src);
}

function licensedBuilding(venue: string): { src: string; credit: string; alt: string } | null {
  const licensed = photoForVenue(venue);
  if (!licensed || !CLEAR_VENUE.has(licensed.src) || isRejectedFile(licensed.src)) return null;
  return { src: licensed.src, credit: licensed.credit, alt: licensed.alt };
}

export type ListingImage = {
  src: string;
  credit: string | null;
  alt: string;
  label: "Event photo" | "Venue photo";
};

/**
 * This event's own verified artwork. A venue photo, a stock shot, or another
 * event's file is not a substitute. Shared Ticketmaster category art is not
 * this event's poster.
 */
export function eventArtwork(input: {
  eventImage?: string | null;
  eventCredit?: string | null;
  title?: string | null;
  venue?: string | null;
}): ListingImage | null {
  const eventImage = input.eventImage?.trim() || "";
  const venue = input.venue?.trim() || "";
  if (!eventImage || isSharedTicketmasterCategoryArt(eventImage)) return null;
  if (!licensedEventImage(eventImage, venue)) return null;
  const title = input.title?.trim();
  return {
    src: eventImage,
    credit: authenticCredit(input.eventCredit),
    alt: title && venue ? `${title} at ${venue}` : title || venue || "Event",
    label: "Event photo",
  };
}

/**
 * Licensed images for a venue card: its verified art, then a clear photo of
 * that building when it is a different file. liv.jpg and e11even.jpg stay out.
 * Event cards use eventArtwork instead of this gallery.
 */
export function listingGallery(input: {
  id: string;
  venue: string;
  title?: string | null;
  kind?: string;
  eventImage?: string | null;
  eventCredit?: string | null;
  venuePhoto?: string | null;
}): ListingImage[] {
  const images: ListingImage[] = [];
  const venue = input.venue?.trim() || "Miami";
  const title = input.title?.trim();
  const eventImage = input.eventImage?.trim() || "";
  if (eventImage && licensedEventImage(eventImage, venue)) {
    images.push({
      src: eventImage,
      credit: authenticCredit(input.eventCredit),
      alt: title ? `${title} at ${venue}` : venue,
      label: "Event photo",
    });
  }
  const venueHero = authorizedVenuePhoto(input.venuePhoto);
  if (venueHero && !images.some((image) => image.src === venueHero)) {
    images.push({
      src: venueHero,
      credit: null,
      alt: venue,
      label: "Venue photo",
    });
  }
  const building = licensedBuilding(input.venue);
  if (building && !images.some((image) => image.src === building.src)) {
    images.push({
      src: building.src,
      credit: building.credit,
      alt: building.alt,
      label: "Venue photo",
    });
  }
  return images;
}

/**
 * Only returns an image when it is the event's own verified art or a licensed
 * photo of that exact building. Unrelated nightlife photos are not a fallback.
 */
export function listingPhoto(input: {
  id: string;
  venue: string;
  kind?: string;
  eventImage?: string | null;
  eventCredit?: string | null;
  venuePhoto?: string | null;
}): { src: string | null; credit: string | null; alt: string; label: "Event photo" | "Venue photo" | null } {
  const eventImage = input.eventImage?.trim() || "";
  if (eventImage && licensedEventImage(eventImage, input.venue)) {
    return {
      src: eventImage,
      credit: authenticCredit(input.eventCredit),
      alt: input.venue || "Event",
      label: "Event photo",
    };
  }
  const venueHero = authorizedVenuePhoto(input.venuePhoto);
  if (venueHero) {
    return { src: venueHero, credit: null, alt: input.venue || "Venue", label: "Venue photo" };
  }
  const building = licensedBuilding(input.venue);
  if (building) {
    return { src: building.src, credit: building.credit, alt: building.alt, label: "Venue photo" };
  }
  return { src: null, credit: null, alt: input.venue || "Wingman", label: null };
}

/**
 * Same photo the Discover card uses: this event's art, then this venue's approved file.
 * Detail and the date-and-time thumbnail call this so Book Now does not drop the card photo.
 */
export function customerListingImage(input: {
  venue?: string | null;
  title?: string | null;
  eventImage?: string | null;
  eventCredit?: string | null;
  venuePhoto?: string | null;
  venueId?: string | null;
}): ListingImage | null {
  const artwork = eventArtwork({
    venue: input.venue,
    title: input.title,
    eventImage: input.eventImage,
    eventCredit: input.eventCredit,
  });
  if (artwork) return artwork;
  const venueId = input.venueId ?? null;
  const dashboard =
    dashboardVenuePhoto(input.venuePhoto, venueId) ?? dashboardVenuePhoto(input.eventImage, venueId);
  const venue = input.venue?.trim() || "Venue";
  if (dashboard) return { src: dashboard, credit: null, alt: venue, label: "Venue photo" };
  const photo = listingPhoto({
    id: venueId || venue,
    venue,
    eventImage: input.eventImage,
    eventCredit: input.eventCredit,
    venuePhoto: input.venuePhoto ?? input.eventImage,
  });
  if (!photo.src || !photo.label) return null;
  return { src: photo.src, credit: photo.credit, alt: photo.alt, label: photo.label };
}

/** True when the card will use the branded fallback instead of a licensed photo. */
export function missingOfficialPhoto(input: Parameters<typeof listingPhoto>[0]): boolean {
  return listingPhoto(input).src == null;
}
