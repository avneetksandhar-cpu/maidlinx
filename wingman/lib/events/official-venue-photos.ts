/**
 * Official photographs taken from each venue's own website and checked by hand.
 * Logos, brand wordmarks, unrelated lifestyle shots, and another artist's flyer
 * are not included. Recurring directory nights use the venue photograph and
 * are labeled as such. Ticketmaster events keep their own posters.
 */

export type OfficialVenuePhoto = {
  andyKey: string | null;
  venueName: string;
  url: string;
  sourcePage: string;
};

export const OFFICIAL_VENUE_PHOTOS: OfficialVenuePhoto[] = [
  {
    andyKey: "clubspace",
    venueName: "Club Space",
    url: "https://www.clubspace.com/assets/og/club-space.jpg",
    sourcePage: "https://www.clubspace.com",
  },
  {
    andyKey: "gekko",
    venueName: "Gekko",
    url: "https://gekko.com/wp-content/uploads/2024/08/LVL_9521-Enhanced-NR-2-1-1.jpg",
    sourcePage: "https://gekko.com/",
  },
  {
    andyKey: "jolene",
    venueName: "Jolene Soundroom Miami",
    url: "https://images.getbento.com/accounts/0fa904fdbe67fa23276afb3556156e9f/media/images/86985Copy_of_21_-05.07.23-_Jolene_-8RY8RY.jpg?w=1200&fit=crop&auto=compress,format&cs=origin&h=600",
    sourcePage: "https://www.jolenesoundroom.com/miami/",
  },
  {
    andyKey: "vendome",
    venueName: "Vendôme",
    url: "https://www.vendome.miami/opengraph-image.jpg",
    sourcePage: "https://www.vendome.miami/",
  },
  {
    andyKey: "baoli",
    venueName: "Bâoli Miami",
    url: "https://baolimiami.com/images/og.jpg",
    sourcePage: "https://baolimiami.com/",
  },
  {
    andyKey: "casaneos",
    venueName: "Casa Neos",
    url: "https://static1.squarespace.com/static/62b466f07050d17e5354ccd7/t/69ea5771187a2966bcc98288/1780431396250/CASA_NEOS_FEB_2025_0329-Enhanced-NR-Edit_FULL_RES.jpg?format=1500w",
    sourcePage: "https://www.casa-neos.com/",
  },
  {
    andyKey: "giselle",
    venueName: "Giselle Miami",
    url: "https://gisellemiami.com/wp-content/uploads/2025/01/dreamRoom-mobile.webp",
    sourcePage: "https://gisellemiami.com/",
  },
  {
    andyKey: "habibi",
    venueName: "Habibi Miami",
    url: "https://habibimia.com/wp-content/uploads/2026/03/Habibi-Miami-24.png",
    sourcePage: "https://habibimia.com/",
  },
  {
    andyKey: "kiki",
    venueName: "Kiki on the River",
    url: "https://www.kikiontheriver.com/wp-content/uploads/2026/04/kiki_home_page_1200.webp",
    sourcePage: "https://www.kikiontheriver.com/",
  },
  {
    andyKey: "leonardo",
    venueName: "Leonardo Miami",
    url: "https://www.leonardomiami.com/assets/img/og-room.jpg",
    sourcePage: "https://www.leonardomiami.com/",
  },
  {
    andyKey: "marion",
    venueName: "Marion Miami",
    url: "https://marionmiami.com/wp-content/uploads/2024/01/Lobster_Tue_V2_web-35.jpg",
    sourcePage: "https://marionmiami.com/",
  },
  {
    andyKey: "seaspice",
    venueName: "Seaspice",
    url: "https://images.getbento.com/accounts/5c6696a4effcfa41cbb21b6bbd2d9d09/media/images/8629Main_dining_room_interior_water.jpg?w=1200&fit=crop&auto=compress,format&cs=origin",
    sourcePage: "https://www.seaspicemiami.com/",
  },
  {
    andyKey: "sexyfish",
    venueName: "Sexy Fish",
    url: "https://sexyfishmiami.com/wp-content/uploads/2026/05/sRGB_22_SF-Stoppi-8246.jpg",
    sourcePage: "https://www.sexyfishmiami.com/",
  },
  {
    andyKey: null,
    venueName: "Komodo Miami",
    url: "https://komodomiami.com/wp-content/uploads/2025/05/DSC_3436.jpg",
    sourcePage: "https://komodomiami.com/",
  },
];

export function officialVenueAttribution(photo: OfficialVenuePhoto): string {
  let host = photo.sourcePage;
  try {
    host = new URL(photo.sourcePage).hostname.replace(/^www\./, "");
  } catch {
    host = photo.sourcePage;
  }
  return `Official venue photograph — ${photo.venueName} (${host})`;
}
