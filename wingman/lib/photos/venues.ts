export type VenuePhoto = {
  src: string;
  alt: string;
  credit: string;
  /** License named on the file we already host. */
  license: string;
  /** Where the rights record lives. Not a hotlinked URL. */
  source: string;
  verifiedOn: string;
};

const VERIFIED_ON = "2026-11-04";
const LOCAL_SOURCE = "Licensed file in /photos/venues. Not downloaded for this audit.";

// liv.jpg and e11even.jpg are a dark crowd and a trophy celebration, not clear
// photos of those buildings. They stay out of this map.
const photos: Record<string, VenuePhoto> = {
  "churchill s pub": {
    src: "/photos/venues/churchills.jpg",
    alt: "Churchill's Pub in Miami",
    credit: "Phillip Pessar, CC BY 2.0",
    license: "CC BY 2.0",
    source: LOCAL_SOURCE,
    verifiedOn: VERIFIED_ON,
  },
  "hard rock stadium": {
    src: "/photos/venues/hard-rock.jpg",
    alt: "Hard Rock Stadium",
    credit: "TheSoccerBoy, CC BY-SA 4.0",
    license: "CC BY-SA 4.0",
    source: LOCAL_SOURCE,
    verifiedOn: VERIFIED_ON,
  },
  "kaseya center": {
    src: "/photos/venues/kaseya.jpg",
    alt: "Kaseya Center in downtown Miami",
    credit: "Phillip Pessar, CC BY 2.0",
    license: "CC BY 2.0",
    source: LOCAL_SOURCE,
    verifiedOn: VERIFIED_ON,
  },
  "the fillmore miami beach at jackie gleason theater": {
    src: "/photos/venues/fillmore.jpg",
    alt: "Fillmore Miami Beach at the Jackie Gleason Theater",
    credit: "Ebyabe, CC BY-SA 3.0",
    license: "CC BY-SA 3.0",
    source: LOCAL_SOURCE,
    verifiedOn: VERIFIED_ON,
  },
  "fillmore miami beach at jackie gleason theater": {
    src: "/photos/venues/fillmore.jpg",
    alt: "Fillmore Miami Beach at the Jackie Gleason Theater",
    credit: "Ebyabe, CC BY-SA 3.0",
    license: "CC BY-SA 3.0",
    source: LOCAL_SOURCE,
    verifiedOn: VERIFIED_ON,
  },
};

export const LICENSED_VENUE_SRCS = new Set(Object.values(photos).map((photo) => photo.src));

function key(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function photoForVenue(name: string | null | undefined): VenuePhoto | null {
  if (!name) return null;
  const normalized = key(name);
  const exact = photos[normalized];
  if (exact) return exact;
  // Ticketmaster sometimes appends the city. The file still has to be that building.
  if (normalized === "kaseya center" || normalized.startsWith("kaseya center ")) return photos["kaseya center"] ?? null;
  if (normalized === "hard rock stadium" || normalized.startsWith("hard rock stadium ")) return photos["hard rock stadium"] ?? null;
  if (normalized === "churchill s pub" || normalized.startsWith("churchill s pub ")) return photos["churchill s pub"] ?? null;
  if (
    normalized.includes("fillmore miami beach") ||
    normalized === "jackie gleason theater" ||
    normalized.startsWith("jackie gleason theater ")
  ) {
    return photos["fillmore miami beach at jackie gleason theater"] ?? null;
  }
  return null;
}
