"use client";

import { trackProductEvent } from "@/lib/analytics/browser";
import { useCartCount } from "@/lib/cart/use-cart";
import { fetchFavouriteIds, toggleFavouriteEvent } from "@/lib/favorites/client";
import { venueLikeId } from "@/lib/favorites/ids";
import { customerFareText } from "@/lib/catalog/customer-copy";
import { reservationAgeCopy } from "@/lib/events/age-copy";
import { customerListingTitle } from "@/lib/events/public-name";
import { addCalendarDays, miamiCalendarDate, weekendRange } from "@/lib/events/timezone";
import { customerListingImage, dashboardVenuePhoto, listingGallery, safeCardImageSrc } from "@/lib/photos/listing";
import type { PublicEvent } from "@/lib/marketplace/queries";
import {
  customerPlaceCategoryLabel,
  isCustomerExploreCategory,
  toCustomerExploreCategory,
  type CustomerExploreCategory,
} from "@/lib/places/catalog";
import { CustomerLegalFooter, CustomerNav, CUSTOMER_PAGE_PADDING } from "@/components/layout/CustomerNav";
import { HomeMenuButton, useHomeMenu } from "@/components/layout/HomeMenu";
import { PhotoFallback, type PhotoTone } from "@/components/ui/PhotoFallback";
import { CATEGORY_SEED_DEFAULTS, isAgreedSlug } from "@/lib/catalog/pricing";
import { Bell, ChevronDown, ChevronRight, Heart, MapPin, Martini, Search, Ship, UtensilsCrossed } from "lucide-react";
import { WingmanMark } from "@/components/brand/WingmanMark";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pullDistance, shouldRefresh } from "@/lib/ui/pull-refresh";
import { useScrollChrome } from "@/lib/ui/use-scroll-chrome";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import {
  createLatestGuard,
  dedupeById,
  DISCOVER_VIEW_KEY,
  mergeStableCards,
  parseDiscoverView,
  toggleId,
} from "@/lib/discover/stable-cards";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Customer explore chips — Nightclubs / Dinner / Yachts only (no Rooftop / Beach Club). */
const EXPLORE: Array<{ id: CustomerExploreCategory; label: string }> = [
  { id: "nightlife", label: "Nightclubs" },
  { id: "dining", label: "Dinner" },
  { id: "yacht", label: "Yachts" },
];

type Card = {
  id: string;
  title: string;
  venue: string;
  neighborhood: string;
  image: string | null;
  images: string[];
  photoLabel: string | null;
  when: string;
  kind: string;
  admission: string | null;
  wingmanAge: string;
  idNotice: string;
  date: string;
  time: string;
  category: string;
  placeCategory: string | null;
  customerStatus: string;
  canBook: boolean;
  ticketUrl: string | null;
  priceText: string | null;
  fareCents: number | null;
  priceType: string | null;
  experienceCategory: string | null;
};

type PlaceCard = {
  id: string;
  name: string;
  slug: string;
  category: string;
  neighborhood: string;
  image: string | null;
  images?: string[];
};

export function DiscoverScreen({
  initialPlaces,
  initialEvents = [],
}: {
  initialPlaces: PlaceCard[];
  initialEvents?: PublicEvent[];
}) {
  const router = useRouter();
  const cartCount = useCartCount();
  const [cards, setCards] = useState<Card[]>(() => cardsFromPublicEvents(initialEvents));
  const [places, setPlaces] = useState<PlaceCard[]>(initialPlaces);
  const [placesReady, setPlacesReady] = useState(initialPlaces.length > 0);
  const [loaded, setLoaded] = useState(initialEvents.length > 0);
  const [error, setError] = useState("");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [placeTab, setPlaceTab] = useState<CustomerExploreCategory>("nightlife");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "tonight" | "tomorrow" | "date" | "weekend" | "trending" | "foryou" | CustomerExploreCategory>("tonight");
  const [calendarDate, setCalendarDate] = useState("");
  const [closedDates, setClosedDates] = useState<string[]>([]);
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullStart = useRef(0);
  const gesture = useRef({ x: 0, y: 0, moved: false });
  const pullDistanceRef = useRef(0);
  const skipInitialEventsFetch = useRef(initialEvents.length > 0);
  const skipInitialPlacesFetch = useRef(initialPlaces.length > 0);
  const nightsGuard = useRef(createLatestGuard());
  const favoriteBusy = useRef(new Set<string>());
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const venueScrollerRef = useRef<HTMLDivElement>(null);
  const venueScrollLeftRef = useRef(0);
  useScrollChrome();
  const { setHandlers } = useHomeMenu();

  // Restore filters + scroll only when coming BACK from a card/place (not on a fresh visit).
  const viewRef = useRef({ filter, query, placeTab, closedDates, calendarDate });
  viewRef.current = { filter, query, placeTab, closedDates, calendarDate };
  useIsoLayoutEffect(() => {
    const urlFilter = new URLSearchParams(window.location.search).get("filter");
    let saved = null as ReturnType<typeof parseDiscoverView>;
    try {
      saved = parseDiscoverView(window.sessionStorage.getItem(DISCOVER_VIEW_KEY));
      window.sessionStorage.removeItem(DISCOVER_VIEW_KEY);
    } catch {
      saved = null;
    }
    if (urlFilter === "tonight") {
      setFilter("tonight");
      setQuery("");
      return;
    }
    if (!saved?.returning) return;
    setFilter(saved.filter as typeof filter);
    setQuery(saved.query);
    setPlaceTab(saved.placeTab as CustomerExploreCategory);
    setClosedDates(saved.closedDates);
    if (saved.calendarDate) setCalendarDate(saved.calendarDate);
    if (saved.scrollY > 0) {
      const target = saved.scrollY;
      let tries = 0;
      const restore = () => {
        window.scrollTo(0, target);
        tries += 1;
        if (tries < 6 && Math.abs(window.scrollY - target) > 8) window.requestAnimationFrame(restore);
      };
      window.requestAnimationFrame(restore);
    }
  }, []);

  // Tonight / This Weekend replace the events below. The venue scroller stays
  // mounted, so a filter change must not jump the sideways position back to 0.
  useIsoLayoutEffect(() => {
    const node = venueScrollerRef.current;
    if (!node) return;
    if (node.scrollLeft !== venueScrollLeftRef.current) node.scrollLeft = venueScrollLeftRef.current;
  }, [filter]);

  function rememberView() {
    try {
      window.sessionStorage.setItem(
        DISCOVER_VIEW_KEY,
        JSON.stringify({ ...viewRef.current, scrollY: window.scrollY, returning: true, savedAt: Date.now() }),
      );
    } catch {
      // Private mode / storage blocked: Back simply opens the default view.
    }
  }

  useEffect(() => {
    setHandlers({
      discoverActive: filter === "all",
      tonightActive: filter === "tonight",
      onDiscover: () => {
        setFilter("all");
        setQuery("");
        if (window.location.search) router.replace("/discover");
      },
      onTonight: () => {
        setFilter("tonight");
        setQuery("");
      },
    });
    return () => setHandlers({});
  }, [filter, router, setHandlers]);

  /**
   * Fetch the feed. Only the newest request may commit (older/slower responses are dropped).
   * `background` refreshes merge into what is on screen: order and photos stay put, and an
   * empty/failed response never wipes a populated list.
   */
  async function loadNights(opts?: { background?: boolean }) {
    const ticket = nightsGuard.current.next();
    const response = await fetch("/api/events?when=all", { cache: "no-store" });
    if (!response.ok) throw new Error("load");
    const payload = (await response.json()) as { events?: Array<Record<string, unknown>> };
    if (!nightsGuard.current.isLatest(ticket)) return;
    const next = cardsFromRecords(payload.events ?? []);
    setCards((prev) => (opts?.background ? mergeStableCards(prev, next) : next));
    setError("");
  }

  useEffect(() => {
    const guard = nightsGuard.current;
    trackProductEvent("discover_viewed");
    if (skipInitialEventsFetch.current) {
      skipInitialEventsFetch.current = false;
      // Soft refresh in background; same ordering as SSR, merged so nothing jumps.
      void loadNights({ background: true }).catch(() => undefined);
    } else {
      void loadNights()
        .catch((error) => {
          console.error(error);
          setError("load");
        })
        .finally(() => setLoaded(true));
    }
    if (skipInitialPlacesFetch.current) {
      skipInitialPlacesFetch.current = false;
    } else {
      void fetch("/api/places")
        .then((response) => (response.ok ? response.json() : null))
        .then((payload: { places?: Array<Record<string, unknown>> } | null) => {
          if (payload) {
            setPlaces((payload.places ?? []).map(toPlace));
          }
        })
        .catch(() => undefined)
        .finally(() => setPlacesReady(true));
    }
    void fetchFavouriteIds()
      .then((result) => {
        if (result.ok) setFavorites(result.ids);
      })
      .catch(() => undefined);
    return () => guard.cancel();
  }, []);

  async function loadPlaces() {
    const response = await fetch("/api/places", { cache: "no-store" });
    if (!response.ok) return;
    const payload = (await response.json()) as { places?: Array<Record<string, unknown>> };
    const next = (payload.places ?? []).map(toPlace);
    setPlaces((prev) => mergePlaceCards(prev, next));
    setPlacesReady(true);
  }

  useLiveCatalog(() => {
    void loadNights({ background: true }).catch(() => undefined);
    void loadPlaces().catch(() => undefined);
  });

  const today = miamiCalendarDate();
  const tomorrow = addCalendarDays(today, 1);
  const weekend = weekendRange();
  const tonight = cards.filter((card) => card.date === today);
  const tomorrowCards = cards.filter((card) => card.date === tomorrow);
  const calendarCards = /^\d{4}-\d{2}-\d{2}$/.test(calendarDate)
    ? cards.filter((card) => card.date === calendarDate)
    : [];
  const tonightIds = new Set(tonight.map((card) => card.id));
  const weekendCards = cards.filter(
    (card) => card.date >= weekend.start && card.date <= weekend.end && !tonightIds.has(card.id),
  );
  const needle = query.trim().toLowerCase();
  function hit(values: Array<string | null | undefined>) {
    if (!needle) return true;
    return values.some((value) => String(value ?? "").toLowerCase().includes(needle));
  }
  const categoryFilter = isCustomerExploreCategory(filter) ? filter : null;
  // Customer explore: Nightclubs / Dinner / Yachts only (legacy rooftops / beach_clubs map into nightlife).
  const customerPlaces = places.filter((place) => toCustomerExploreCategory(place.category) != null);
  const placePool = categoryFilter
    ? customerPlaces.filter((place) => toCustomerExploreCategory(place.category) === categoryFilter)
    : filter === "all" && !needle
      ? customerPlaces.filter((place) => toCustomerExploreCategory(place.category) === placeTab)
      : customerPlaces;
  const categoryVenues = new Set(placePool.map((place) => place.name.toLowerCase()));
  const venueRow = uniqueVenueCards(
    placePool.filter((place) => hit([place.name, place.neighborhood, placeLabel(place.category), placeAlias(place.category)])),
  );
  function eventMatches(card: Card) {
    if (hit([card.title, card.venue, card.kind, card.neighborhood, card.admission])) return true;
    const venuePlace = places.find((place) => place.name.toLowerCase() === card.venue.toLowerCase());
    return Boolean(venuePlace && hit([placeLabel(venuePlace.category), placeAlias(venuePlace.category), venuePlace.name]));
  }
  const searchedTonight = tonight.filter((card) => eventMatches(card));
  const searchedWeekend = weekendCards.filter((card) => eventMatches(card));
  const datedEvents = cards.filter((card) => card.date >= today && eventMatches(card));
  const eventsByDate = byDate(datedEvents);
  const searchResults = needle ? byDate(datedEvents) : [];
  const categoryEvents = categoryFilter
    ? cards.filter(
        (card) =>
          card.date >= today &&
          eventMatches(card) &&
          (toCustomerExploreCategory(card.placeCategory ?? "") === categoryFilter ||
            categoryVenues.has(card.venue.toLowerCase())),
      )
    : [];
  const categoryByDate = byDate(categoryEvents);
  const filtering = filter !== "all" || needle.length > 0;
  const weekendAll = datedEvents.filter((card) => card.date >= weekend.start && card.date <= weekend.end);
  const trendingCards = datedEvents.filter((card) => Boolean(card.image));
  const forYouCards = datedEvents.filter((card) => favorites.includes(card.id));
  const showingTonight = (filter === "tonight" || filter === "all") && !needle;
  const spotlight =
    filter === "weekend" ? weekendAll
    : filter === "trending" ? trendingCards
    : filter === "foryou" ? forYouCards
    : filter === "tomorrow" ? tomorrowCards.filter((card) => eventMatches(card))
    : filter === "date" ? calendarCards.filter((card) => eventMatches(card))
    : categoryFilter ? categoryEvents
    : showingTonight ? searchedTonight
    : datedEvents;
  const calendarHeading = /^\d{4}-\d{2}-\d{2}$/.test(calendarDate)
    ? new Date(`${calendarDate}T00:00:00.000Z`).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : "Choose a date";
  const sectionTitle =
    filter === "weekend" ? "This Weekend"
    : filter === "trending" ? "Trending"
    : filter === "foryou" ? "For You"
    : filter === "tomorrow" ? "Tomorrow in Miami"
    : filter === "date" ? calendarHeading
    : categoryFilter ? (EXPLORE.find((tab) => tab.id === categoryFilter)?.label ?? "Experiences")
    : needle ? "Search"
    : "Tonight in Miami";
  const chip = filter === "all" ? "tonight" : filter;
  function clearFilters() {
    setQuery("");
    setFilter("all");
    setPlaceTab("nightlife");
  }

  function onPullStart(event: React.TouchEvent) {
    if (window.scrollY > 2 || refreshing) return;
    pullStart.current = event.touches[0]?.clientY ?? 0;
    pullDistanceRef.current = 0;
  }

  function onPullMove(event: React.TouchEvent) {
    const next = pullDistance(pullStart.current, event.touches[0]?.clientY ?? pullStart.current, window.scrollY);
    pullDistanceRef.current = next;
    setPull(next);
  }

  function onPullEnd() {
    const distance = pullDistanceRef.current;
    pullDistanceRef.current = 0;
    setPull(0);
    if (!shouldRefresh(distance) || refreshing) return;
    setRefreshing(true);
    void loadNights({ background: true })
      // A failed refresh keeps the nights already on screen instead of replacing them with an error.
      .catch(() => {
        if (cardsRef.current.length === 0) setError("load");
      })
      .finally(() => {
        setLoaded(true);
        setRefreshing(false);
      });
  }

  async function toggleFavorite(id: string) {
    // One in-flight request per card: rapid double taps must not race or duplicate the id.
    if (favoriteBusy.current.has(id)) return;
    favoriteBusy.current.add(id);
    try {
      const result = await toggleFavouriteEvent(id);
      if (!result.ok) {
        if (result.status === 401) {
          rememberView();
          router.push(`/auth?next=${encodeURIComponent("/discover")}`);
        }
        return;
      }
      setFavorites((current) => toggleId(current, id, result.saved));
    } catch {
      // Network blip: leave the heart as it was.
    } finally {
      favoriteBusy.current.delete(id);
    }
  }

  return (
    <main
      className="mx-auto min-h-dvh max-w-[430px] overflow-x-hidden bg-[#09090D] text-[#F6F1E7]"
      style={{ paddingBottom: `calc(${CUSTOMER_PAGE_PADDING} + 16px)` }}
      onPointerDown={(event) => {
        gesture.current = { x: event.clientX, y: event.clientY, moved: false };
      }}
      onPointerMove={(event) => {
        const dx = Math.abs(event.clientX - gesture.current.x);
        const dy = Math.abs(event.clientY - gesture.current.y);
        if (dx > 10 || dy > 10) gesture.current.moved = true;
      }}
      onTouchStart={onPullStart}
      onTouchMove={onPullMove}
      onTouchEnd={onPullEnd}
      onClickCapture={(event) => {
        if (gesture.current.moved) {
          event.preventDefault();
          event.stopPropagation();
          gesture.current.moved = false;
          return;
        }
        const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]");
        const href = anchor?.getAttribute("href") ?? "";
        if (href.startsWith("/experience/") || href.startsWith("/place/")) rememberView();
      }}
    >
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 bg-[#09090D] px-4 pb-2 pt-[max(0.45rem,env(safe-area-inset-top))]">
        <button type="button" className="flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-semibold" style={{ border: "1px solid rgba(255,79,163,0.35)", background: "#1a1024" }} aria-label="Miami">
          <MapPin size={14} color="#FF4FA3" aria-hidden />
          Miami
          <ChevronDown size={14} className="text-white/70" aria-hidden />
        </button>
        <Link href="/discover" className="flex min-w-0 items-center justify-center gap-1.5" aria-label="Wingman">
          <WingmanMark size={28} priority />
          <span className="truncate text-[18px] font-semibold tracking-[-0.03em] text-white">Wingman</span>
        </Link>
        <div className="flex shrink-0 items-center">
          <HomeMenuButton className="flex h-10 w-10 items-center justify-center text-[#F6F1E7]" />
          <Link href="/profile/notifications" className="flex h-10 w-10 items-center justify-center" aria-label="Notifications">
            <Bell size={20} />
          </Link>
        </div>
      </header>
      {pull > 8 || refreshing ? (
        <p className="px-4 pt-3 text-center text-xs font-semibold text-[#FF6FA6]">{refreshing || pull > 64 ? "Refreshing nights" : "Pull to refresh"}</p>
      ) : null}
      <section className="wm-discover-hero relative mx-4 mt-2 px-4 pb-4 pt-5" style={{ position: "relative", borderRadius: 28, overflow: "hidden" }}>
        <HeroWash />
        <div className="relative z-10">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-[#FF6FA6]">MIAMI AFTER DARK</p>
        <h1 className="mt-1 text-[34px] font-semibold tracking-[-0.045em]" style={{ lineHeight: 1.05, maxWidth: "15.5rem" }}>Discover<br />Experiences</h1>
        <p className="mt-2 text-[13px] text-white/70">Nightclubs, yachts, and dining.</p>
        <label
          className="mt-4 flex items-center rounded-full"
          style={{ height: 44, paddingLeft: 12, paddingRight: 16, gap: 8, background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.1)" }}
        >
          <span className="sr-only">Search events, venues, or experiences</span>
          <Search size={16} className="pointer-events-none shrink-0 text-white/40" aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            type="search"
            enterKeyHint="search"
            placeholder="Search events, venues, or experiences"
            className="min-w-0 flex-1 bg-transparent text-[14px] leading-none text-white outline-none placeholder:text-white/40"
            style={{ height: 20, lineHeight: "20px", padding: 0, margin: 0, border: 0, background: "transparent", appearance: "none", WebkitAppearance: "none" }}
          />
        </label>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {([
            ["nightlife", "Nightclubs", Martini],
            ["yacht", "Yachts", Ship],
            ["dining", "Dining", UtensilsCrossed],
          ] as const).map(([id, label, Icon]) => {
            const selected = filter === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setFilter(selected ? "tonight" : id);
                  if (isCustomerExploreCategory(id)) setPlaceTab(id);
                }}
                className="flex flex-col items-center gap-1.5"
              >
                <span
                  className="flex h-14 w-14 items-center justify-center rounded-2xl border"
                  style={{
                    color: "#FF4FA3",
                    borderColor: selected ? "#FF1478" : "rgba(255,255,255,0.1)",
                    background: selected ? "rgba(255,20,120,0.2)" : "rgba(0,0,0,0.35)",
                  }}
                >
                  <Icon size={22} color="#FF4FA3" strokeWidth={1.75} aria-hidden />
                </span>
                <span className="max-w-full truncate text-center text-[11px] font-medium leading-tight text-white/80">{label}</span>
              </button>
            );
          })}
        </div>
        </div>
      </section>
      <div className="mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="toolbar" aria-label="Discover filters">
        {([
          ["tonight", "Tonight"],
          ["tomorrow", "Tomorrow"],
          ["weekend", "This Weekend"],
          ["trending", "Trending"],
          ["foryou", "For You"],
        ] as const).map(([id, label]) => {
          const selected = chip === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setQuery("");
                setFilter(id);
              }}
              className="h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold"
              style={selected ? { background: "#FF1478", color: "#fff" } : { background: "#1a1422", color: "rgba(255,255,255,0.75)" }}
            >
              {label}
            </button>
          );
        })}
        <input
          type="date"
          aria-label="Calendar date"
          min={today}
          value={calendarDate}
          onChange={(event) => {
            const next = event.target.value;
            setQuery("");
            setCalendarDate(next);
            setFilter(next ? "date" : "tonight");
          }}
          className="h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold text-white"
          style={filter === "date" ? { background: "#FF1478" } : { background: "#1a1422" }}
        />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 px-4">
        <Link href="/map" className="flex h-11 items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold" style={{ border: "1px solid #FF4FA3", color: "#FF4FA3" }}>
          <MapPin size={15} color="#FF4FA3" aria-hidden /> Map <ChevronRight size={16} color="#FF4FA3" aria-hidden />
        </Link>
        <Link href="/search?step=1" className="flex h-11 items-center justify-center rounded-full bg-[#FF1478] text-[14px] font-semibold text-white">
          Plan My Night
        </Link>
      </div>

      <div>
        {!loaded && !placesReady ? <EventSkeleton /> : null}
        {loaded && error ? (
          <div className="px-4 pt-4">
            <p className="text-sm text-white/70">Something went wrong.</p>
            <button type="button" onClick={() => window.location.reload()} className="mt-3 h-11 rounded-full bg-white px-5 text-sm font-semibold text-[#09090D]">Try Again</button>
          </div>
        ) : null}
        {venueRow.length > 0 ? (
          <section className="wm-venue-band mt-5" aria-labelledby="discover-venues-heading">
            <h2 id="discover-venues-heading" className="px-4 text-[22px] font-semibold tracking-[-0.03em]">Venues</h2>
            <div
              ref={venueScrollerRef}
              className="wm-venue-row"
              role="list"
              aria-labelledby="discover-venues-heading"
              onScroll={(event) => {
                venueScrollLeftRef.current = event.currentTarget.scrollLeft;
              }}
            >
              {venueRow.map((place) => {
                return (
                  <div key={place.id} role="listitem" className="min-w-0 overflow-hidden" data-customer-venue={place.name} data-customer-photo={place.image ?? ""}>
                    <VenueSwipeCard
                      place={place}
                      href={`/experience/venue-${place.id}`}
                      fareCents={categoryFareCents(place.category)}
                      saved={favorites.includes(venueLikeId(place.id))}
                      onSave={() => void toggleFavorite(venueLikeId(place.id))}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
        <section className="mt-5">
          <h2 id="discover-spotlight-heading" className="px-4 text-[22px] font-semibold tracking-[-0.03em]">{sectionTitle}</h2>
          {loaded && !error && showingTonight && spotlight.length === 0 ? (
            <p className="px-4 pt-4 text-sm font-semibold">No events tonight</p>
          ) : null}
          {loaded && !error && !showingTonight && spotlight.length === 0 ? (
            <EmptyHint
              title={filter === "foryou" ? "Nothing saved yet." : "Nothing here right now."}
              body={filter === "foryou" ? "Hearts you save on a night show up here." : undefined}
              onClear={filtering ? clearFilters : undefined}
            />
          ) : null}
          {spotlight.length > 0 ? (
            <div className="mt-3 flex flex-col gap-4 px-4" role="list" aria-labelledby="discover-spotlight-heading">
              {spotlight.map((card) => (
                <div key={card.id} role="listitem" className="min-w-0">
                  <CompactNightCard card={card} saved={favorites.includes(card.id)} onSave={() => void toggleFavorite(card.id)} />
                </div>
              ))}
            </div>
          ) : null}
        </section>
        <CustomerLegalFooter />
      </div>

      <CustomerNav cartCount={cartCount} />
    </main>
  );
}

/** Palm sunset photo behind the hero copy. Scrim keeps the title and tiles readable. */
function HeroWash() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden style={{ borderRadius: 28 }}>
      <img
        src="/brand/miami-palms-sunset.png"
        alt=""
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "center center" }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "linear-gradient(180deg, rgba(7,11,20,0.22) 0%, rgba(7,11,20,0.38) 46%, rgba(7,11,20,0.62) 100%)",
        }}
      />
    </div>
  );
}

function categoryFareCents(category: string): number | null {
  const explore = toCustomerExploreCategory(category);
  if (explore === "dining") return CATEGORY_SEED_DEFAULTS.dinner.priceCents;
  if (explore === "yacht") return CATEGORY_SEED_DEFAULTS.yacht.priceCents;
  if (explore === "nightlife") return CATEGORY_SEED_DEFAULTS.nightclub.priceCents;
  return null;
}

function venueFareText(category: string, cents: number): string {
  const explore = toCustomerExploreCategory(category);
  const slug = explore === "dining" ? "dinner" : explore === "yacht" ? "yacht" : explore === "nightlife" ? "nightclub" : null;
  return customerFareText({ cents, slug, priceType: slug === "dinner" ? "per_booking" : "per_person" });
}

function eventFareText(card: Card): string {
  const slug = isAgreedSlug(card.experienceCategory)
    ? card.experienceCategory
    : toCustomerExploreCategory(card.placeCategory ?? card.category) === "dining"
      ? "dinner"
      : toCustomerExploreCategory(card.placeCategory ?? card.category) === "yacht"
        ? "yacht"
        : toCustomerExploreCategory(card.placeCategory ?? card.category) === "nightlife"
          ? "nightclub"
          : card.experienceCategory;
  return customerFareText({ cents: card.fareCents, slug, priceType: card.priceType });
}

function VenueSwipeCard({
  place,
  href,
  fareCents,
  saved,
  onSave,
}: {
  place: PlaceCard;
  href: string;
  fareCents: number | null;
  saved: boolean;
  onSave: () => void;
}) {
  const tone: PhotoTone =
    toCustomerExploreCategory(place.category) === "yacht"
      ? "yacht"
      : toCustomerExploreCategory(place.category) === "dining"
        ? "dining"
        : "nightlife";
  const kind = placeLabel(place.category);
  return (
    <article className="relative min-w-0">
      <Link href={href} className="absolute inset-0 z-[1]" aria-label={place.name} />
      <div className="wm-compact-photo" style={{ position: "relative", height: 108, minHeight: 108, overflow: "hidden", borderRadius: 16, background: "#141018" }}>
        <PhotoFallback src={place.image} alt={place.name} label={place.name} tone={tone} hideLabel eager />
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onSave();
          }}
          aria-label={saved ? "Remove saved venue" : "Save venue"}
          aria-pressed={saved}
          className="absolute right-2 top-2 z-[2] flex h-8 w-8 items-center justify-center rounded-full bg-black/45"
        >
          <Heart size={15} className={saved ? "fill-[#FF1478] text-[#FF1478]" : "text-white"} />
        </button>
      </div>
      <h3 className="mt-2 truncate text-[14px] font-semibold leading-tight">{place.name}</h3>
      <p className="mt-0.5 truncate text-[11px] leading-tight text-white/55">{place.neighborhood ? `${kind} · ${place.neighborhood}` : kind}</p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-1 gap-y-1">
        {fareCents ? <span className="text-[13px] font-semibold leading-none">{venueFareText(place.category, fareCents)}</span> : <span />}
        <Link
          href={href}
          className="relative z-[2] inline-flex h-7 max-w-full shrink-0 items-center whitespace-nowrap rounded-full bg-[#FF1478] px-2.5 text-[11px] font-semibold text-white"
        >
          Book Now
        </Link>
      </div>
    </article>
  );
}

function CompactNightCard({ card, saved, onSave }: { card: Card; saved: boolean; onSave: () => void }) {
  const href = card.canBook ? `/experience/${card.id}` : card.ticketUrl?.startsWith("http") ? card.ticketUrl : `/events/${card.id}`;
  const label = card.canBook ? "Book Now" : card.ticketUrl?.startsWith("http") ? "Official Tickets" : "View Event";
  const external = href.startsWith("http");
  const tone: PhotoTone = card.placeCategory === "yacht" || card.category === "yacht" ? "yacht" : toCustomerExploreCategory(card.placeCategory ?? card.category) === "dining" ? "dining" : "nightlife";
  return (
    <article className="relative min-w-0" data-customer-event={card.title} data-customer-when={card.when} data-customer-price={card.fareCents ? eventFareText(card) : ""}>
      {external ? (
        <a href={href} target="_blank" rel="noreferrer" className="absolute inset-0 z-[1]" aria-label={card.title} />
      ) : (
        <Link href={href} className="absolute inset-0 z-[1]" aria-label={card.title} />
      )}
      <div className="wm-compact-photo" style={{ position: "relative", height: 108, minHeight: 108, overflow: "hidden", borderRadius: 16, background: "#141018" }}>
        <PhotoFallback src={card.image} alt={card.image ? card.title : ""} label={card.title} tone={tone} hideLabel eager />
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onSave();
          }}
          aria-label={saved ? "Remove saved event" : "Save event"}
          aria-pressed={saved}
          className="absolute right-2 top-2 z-[2] flex h-8 w-8 items-center justify-center rounded-full bg-black/45"
        >
          <Heart size={15} className={saved ? "fill-[#FF1478] text-[#FF1478]" : "text-white"} />
        </button>
      </div>
      <h3 className="mt-2 truncate text-[14px] font-semibold leading-tight">{card.title}</h3>
      <p className="mt-0.5 truncate text-[11px] leading-tight text-white/55">{[card.kind, card.time, card.neighborhood].filter(Boolean).join(" · ")}</p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-1 gap-y-1">
        {card.fareCents ? <span className="text-[13px] font-semibold leading-none">{eventFareText(card)}</span> : <span />}
        <Link
          href={href}
          {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
          className="relative z-[2] inline-flex h-7 max-w-full shrink-0 items-center whitespace-nowrap rounded-full bg-[#FF1478] px-2.5 text-[11px] font-semibold text-white"
        >
          {label}
        </Link>
      </div>
    </article>
  );
}

function EventSkeleton() {
  return (
    <div className="px-4" aria-hidden>
      <div className="h-44 animate-pulse rounded-2xl bg-white/[0.06]" />
      <div className="mt-3 h-4 w-40 animate-pulse rounded bg-white/[0.06]" />
      <div className="mt-2 h-3 w-24 animate-pulse rounded bg-white/[0.04]" />
    </div>
  );
}

function EmptyHint({ title, body, onClear }: { title: string; body?: string; onClear?: () => void }) {
  return (
    <div className="px-4 py-6">
      <p className="text-sm font-semibold">{title}</p>
      {body ? <p className="mt-2 text-sm leading-6 text-white/55">{body}</p> : null}
      {onClear ? (
        <button type="button" onClick={onClear} className="mt-3 h-11 rounded-full bg-white px-5 text-sm font-semibold text-[#09090D]">
          Explore All
        </button>
      ) : null}
    </div>
  );
}

function placeAlias(category: string) {
  const mapped = toCustomerExploreCategory(category) ?? category;
  if (mapped === "nightlife") return "nightclub nightclubs club";
  if (mapped === "dining") return "dinner restaurant restaurants";
  if (mapped === "yacht") return "yacht yachts";
  return "";
}

function placeLabel(category: string) {
  return EXPLORE.find((tab) => tab.id === toCustomerExploreCategory(category))?.label ?? customerPlaceCategoryLabel(category);
}

function isDiscoverableRecord(event: Record<string, unknown>): boolean {
  if (event.wingmanAvailable === true || event.bookable === true) return true;
  if (event.listingLane === "discovery" || event.listingLane === "bookable") return true;
  const discovery = String(event.discoveryStatus ?? "");
  return discovery === "discovery_ready" || discovery === "bookable";
}

function cardsFromPublicEvents(events: PublicEvent[]): Card[] {
  return cardsFromRecords(events as unknown as Array<Record<string, unknown>>);
}

function cardsFromRecords(events: Array<Record<string, unknown>>): Card[] {
  return dedupeById(events).filter(isDiscoverableRecord).map(toCard);
}

function toCard(event: Record<string, unknown>): Card {
  const venue = String(event.venueName ?? "");
  const title = customerListingTitle(String(event.name ?? ""), event.performer ? String(event.performer) : null);
  const genre = event.musicGenre ? String(event.musicGenre) : "";
  const experienceCategory = event.experienceCategory ? String(event.experienceCategory) : "";
  const category = experienceCategory === "pool_party" ? "Pool Party" : event.category ? String(event.category) : "";
  const kind = experienceCategory === "pool_party"
    ? "Pool Party"
    : [genre, category].find((value) => value && !genericKind(value)) || category || "Event";
  const age = reservationAgeCopy(String(event.ageRequirement ?? ""), title);
  const artwork = customerListingImage({
    venue,
    title,
    eventImage: event.imageUrl ? String(event.imageUrl) : null,
    eventCredit: event.imageAttribution ? String(event.imageAttribution) : null,
    venuePhoto: event.venuePhoto ? String(event.venuePhoto) : null,
    venueId: event.venueId ? String(event.venueId) : null,
  });
  const image = artwork?.src ?? null;
  return {
    id: String(event.id),
    title,
    venue,
    neighborhood: String(event.neighborhood || event.area || "Miami"),
    image,
    images: image ? [image] : [],
    photoLabel: artwork?.label ?? null,
    when: formatWhen(String(event.localDate ?? ""), displayTime(String(event.localTimeText ?? ""))),
    kind,
    admission: age.admission,
    wingmanAge: age.wingman,
    idNotice: age.wingman,
    date: String(event.localDate ?? ""),
    time: displayTime(String(event.localTimeText ?? "")),
    category: category,
    placeCategory: event.placeCategory ? String(event.placeCategory) : null,
    customerStatus: typeof event.customerStatus === "string" ? event.customerStatus : "",
    canBook: event.canBook === true || event.wingmanAvailable === true,
    ticketUrl: event.officialSourceUrl ? String(event.officialSourceUrl) : null,
    priceText: event.priceText ? String(event.priceText) : null,
    fareCents: typeof event.experiencePriceCents === "number" && event.experiencePriceCents >= 1 ? event.experiencePriceCents : null,
    priceType: event.priceType === "per_person" || event.priceType === "per_booking" ? event.priceType : null,
    experienceCategory: event.experienceCategory ? String(event.experienceCategory) : null,
  };
}

function mergePlaceCards(prev: PlaceCard[], next: PlaceCard[]): PlaceCard[] {
  if (prev.length === 0) return next;
  if (next.length === 0) return prev;
  const nextById = new Map(next.map((place) => [place.id, place]));
  const kept: PlaceCard[] = [];
  for (const old of prev) {
    const fresh = nextById.get(old.id);
    if (!fresh) continue;
    nextById.delete(old.id);
    kept.push(fresh);
  }
  return [...kept, ...next.filter((place) => nextById.has(place.id))];
}

function toPlace(place: Record<string, unknown>): PlaceCard {
  const name = String(place.name ?? "");
  const id = String(place.id ?? "");
  const hero = place.heroImage ? String(place.heroImage) : null;
  const dashboard = dashboardVenuePhoto(hero, id);
  const images = listingGallery({
    id: id || name,
    venue: name,
    title: name,
    eventImage: dashboard ? null : hero,
    venuePhoto: dashboard ?? hero,
  }).map((image) => image.src);
  const own = dashboard ?? images.find((src) => safeCardImageSrc(src)) ?? null;
  return {
    id,
    name,
    slug: String(place.slug ?? ""),
    category: String(place.category ?? ""),
    neighborhood: String(place.contentStatus) === "VERIFIED" ? String(place.neighborhood ?? "") : "",
    images: own ? [own] : [],
    image: own,
  };
}

/** One card per public place, and only that place's own photo. A repeated file is dropped. */
function uniqueVenueCards(places: PlaceCard[]): PlaceCard[] {
  const seenIds = new Set<string>();
  const seenPhotos = new Set<string>();
  const row: PlaceCard[] = [];
  for (const place of places) {
    if (!place.id || seenIds.has(place.id)) continue;
    const src = safeCardImageSrc(place.image);
    if (!src) continue;
    const photoKey = src.split(/[?#]/)[0];
    if (seenPhotos.has(photoKey)) continue;
    seenIds.add(place.id);
    seenPhotos.add(photoKey);
    row.push({ ...place, image: src, images: [src] });
  }
  return row;
}

function timeMinutes(time: string) {
  const match = time.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return 24 * 60;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const mer = match[3]?.toUpperCase();
  if (mer === "PM" && hour < 12) hour += 12;
  if (mer === "AM" && hour === 12) hour = 0;
  return hour * 60 + minute;
}

function byDate(cards: Card[]) {
  return groupByDate(
    dedupeById(cards).sort(
      (a, b) => a.date.localeCompare(b.date) || timeMinutes(a.time) - timeMinutes(b.time) || a.title.localeCompare(b.title),
    ),
  );
}

function groupByDate(cards: Card[]) {
  const groups: Array<{ date: string; label: string; cards: Card[] }> = [];
  for (const card of cards) {
    const current = groups[groups.length - 1];
    if (!current || current.date !== card.date) {
      groups.push({ date: card.date, label: formatPlanDate(card.date), cards: [card] });
    } else {
      current.cards.push(card);
    }
  }
  return groups;
}

function formatPlanDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatWhen(date: string, time: string) {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return time;
  const stamp = new Date(Date.UTC(year, month - 1, day));
  const weekday = stamp.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const monthName = stamp.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return [weekday, `${monthName} ${day}`, time].filter(Boolean).join(" · ");
}

function displayTime(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed || /check source/i.test(trimmed)) return "";
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return trimmed;
  const hour = Number(match[1]);
  const mer = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${match[2]} ${mer}`;
}

function genericKind(value: string) {
  return ["other", "music", "n/a", "none", "general", "undefined"].includes(value.trim().toLowerCase());
}
