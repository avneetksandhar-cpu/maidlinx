import { MIAMI_CAMERA } from "@/lib/map/pins";

/** Public OpenFreeMap style. No API key and no server secret is sent to the browser. */
export const STREET_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";

/** Keeps the framed pin above the category bar and clear of the booking card. */
export const STREET_PADDING = { top: 128, right: 72, bottom: 228, left: 18 };

/** Miami and Miami Beach. Fort Lauderdale is north of this and stays reachable by zooming out. */
export const MIAMI_FRAME = { south: 25.68, north: 25.98, west: -80.36, east: -80.07 };

export const SOUTH_FLORIDA_BOUNDS: [[number, number], [number, number]] = [
  [-80.95, 25.28],
  [-79.75, 26.65],
];

type Coord = { latitude: number; longitude: number };

export function inMiamiFrame(pin: Coord): boolean {
  return (
    pin.latitude >= MIAMI_FRAME.south &&
    pin.latitude <= MIAMI_FRAME.north &&
    pin.longitude >= MIAMI_FRAME.west &&
    pin.longitude <= MIAMI_FRAME.east
  );
}

/** Pins that should fill the first camera. Falls back to every pin when none sit in Miami. */
export function initialFramePins<T extends Coord>(pins: T[]): T[] {
  const miami = pins.filter((pin) => inMiamiFrame(pin));
  return miami.length > 0 ? miami : pins;
}

export function boundsOf(pins: Coord[]): { south: number; north: number; west: number; east: number } | null {
  if (pins.length === 0) return null;
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const pin of pins) {
    south = Math.min(south, pin.latitude);
    north = Math.max(north, pin.latitude);
    west = Math.min(west, pin.longitude);
    east = Math.max(east, pin.longitude);
  }
  return { south, north, west, east };
}

export const DEFAULT_CAMERA = {
  longitude: MIAMI_CAMERA.longitude,
  latitude: MIAMI_CAMERA.latitude,
  zoom: 14,
};

/**
 * Street names in the public tiles show up close in. Zoom 14 frames the Miami Beach
 * venues, the bay, and named streets. Zooming out reaches the rest of Miami and Fort Lauderdale.
 */
export function openingView(pins: Coord[]): { longitude: number; latitude: number; zoom: number } {
  const miami = initialFramePins(pins);
  const beach = miami.filter((pin) => pin.longitude >= -80.2);
  const focus = beach.length > 0 ? beach : miami;
  const box = boundsOf(focus);
  if (!box) return DEFAULT_CAMERA;
  return {
    latitude: (box.south + box.north) / 2,
    longitude: (box.west + box.east) / 2,
    zoom: 14,
  };
}

/**
 * The stock dark style draws roads and water almost the same color.
 * These overrides keep a navy basemap while roads, names, and the bay stay readable.
 * Layer ids belong to the OpenFreeMap dark style. Missing layers are ignored.
 */
export const READABLE_STREET_PAINT: Array<[string, string, string | number]> = [
  ["background", "background-color", "#0b1220"],
  ["water", "fill-color", "#18405c"],
  ["waterway", "line-color", "#1d5578"],
  ["water_name", "text-color", "#b7e4f5"],
  ["water_name", "text-halo-color", "#0b1220"],
  ["landuse_residential", "fill-color", "#121b2e"],
  ["landuse_park", "fill-color", "#14352c"],
  ["building", "fill-color", "#162338"],
  ["building", "fill-outline-color", "#2a4060"],
  ["highway_path", "line-color", "#3a5270"],
  ["highway_minor", "line-color", "#6e89a8"],
  ["highway_major_subtle", "line-color", "#7f98b5"],
  ["highway_major_casing", "line-color", "#0d1828"],
  ["highway_major_inner", "line-color", "#d5e2ef"],
  ["highway_motorway_subtle", "line-color", "#8ea6c2"],
  ["highway_motorway_casing", "line-color", "#0d1828"],
  ["highway_motorway_inner", "line-color", "#f2f6fb"],
  ["highway_name_other", "text-color", "#f4f8fc"],
  ["highway_name_other", "text-halo-color", "#0b1220"],
  ["highway_name_other", "text-halo-width", 1.6],
  ["highway_name_motorway", "text-color", "#f7fbff"],
  ["highway_name_motorway", "text-halo-color", "#0b1220"],
  ["place_suburb", "text-color", "#d7f3ff"],
  ["place_suburb", "text-halo-color", "#0b1220"],
  ["place_city", "text-color", "#f6f1e7"],
  ["place_city", "text-halo-color", "#0b1220"],
  ["place_town", "text-color", "#f6f1e7"],
  ["place_town", "text-halo-color", "#0b1220"],
  ["place_village", "text-color", "#d7f3ff"],
  ["place_village", "text-halo-color", "#0b1220"],
  ["place_other", "text-color", "#d5e4f2"],
  ["place_other", "text-halo-color", "#0b1220"],
];
