/** Customer-facing listing title: never show internal "admin test" labels or under-21 admission. */
export function publicListingName(name: string): string {
  const raw = String(name ?? "");
  const withoutAdmin = raw.replace(/\s*[(\[]\s*admin[\s-]*test\s*[)\]]/gi, "");
  const clean = stripUnder21Admission(withoutAdmin).replace(/\s+/g, " ").trim();
  return clean || withoutAdmin.replace(/\s+/g, " ").trim() || raw.trim();
}

/**
 * Card, map, and detail use this event's own name.
 * A different performer must not retitle the listing or point the card at another night.
 * The link still uses this occurrence's id.
 */
export function customerListingTitle(name: string, performer?: string | null): string {
  const eventName = publicListingName(name);
  if (eventName) return eventName;
  return publicListingName(String(performer ?? ""));
}

/** Drop 18+ / all-ages claims from a title. 21+ stays. */
export function stripUnder21Admission(name: string): string {
  return name
    .replace(/\s*[([（][^)\]）]*\b(?:ages?\s*)?(?:1[0-8]|[0-9])\s*\+[^)\]）]*[)\]）]/gi, "")
    .replace(/\s*[-–—|:,]\s*(?:ages?\s+)?(?:1[0-8]|[0-9])\s*\+/gi, "")
    .replace(/\b(?:ages?\s+)?(?:1[0-8]|[0-9])\s*\+/gi, "")
    .replace(/\ball[-\s]?ages\b/gi, "")
    .replace(/\s*[-–—|:]\s*$/g, "")
    .replace(/[([（]\s*[)\]）]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
