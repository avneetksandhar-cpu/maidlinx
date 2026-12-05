/**
 * Optional publishable Google Maps key. The customer /map page does not read it.
 * Streets render from the public OpenFreeMap style, so a server Places or
 * geocoding key is never sent to the browser. This status stays on the
 * experiences API for callers that still ask whether a Google browser key exists.
 * The value is never logged.
 */
export const MAP_BROWSER_KEY_ENV = "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY";

export function browserMapKey(): string | null {
  const value = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? "";
  return value.length > 0 ? value : null;
}

export function mapTilesStatus(): "google" | "unconfigured" {
  return browserMapKey() ? "google" : "unconfigured";
}
