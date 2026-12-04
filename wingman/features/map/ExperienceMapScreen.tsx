"use client";

import { MapCanvas, type MapFocus } from "@/features/map/MapCanvas";
import { PhotoFallback, type PhotoTone } from "@/components/ui/PhotoFallback";
import { applyExperienceFilters, clusterMapPins, directionsUrl, sheetModel, type MapDateFilter, type MapPin, type MapVibe } from "@/lib/map/pins";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { miamiCalendarDate, weekendRange } from "@/lib/events/timezone";
import { Calendar, Martini, Ship, SlidersHorizontal, UtensilsCrossed, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

type DraftFilters = {
  category: string;
  dateFilter: MapDateFilter;
  priceMin: number;
  priceMax: number;
  vibe: MapVibe;
};

const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "nightclub", label: "Nightclubs", icon: Martini },
  { id: "dinner", label: "Dining", icon: UtensilsCrossed },
  { id: "yacht", label: "Yachts", icon: Ship },
] as const;

export function ExperienceMapScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get("event");
  const [pins, setPins] = useState<MapPin[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(requested);
  const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locateError, setLocateError] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dateFilter, setDateFilter] = useState<MapDateFilter>("all");
  const [priceMin, setPriceMin] = useState(0);
  const [priceMax, setPriceMax] = useState(5000);
  const [vibe, setVibe] = useState<MapVibe>("all");
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const scrolling = useRef(false);
  const focusedRequest = useRef<string | null>(null);

  async function loadPins(cancelled?: () => boolean) {
    try {
      const response = await fetch("/api/map/experiences", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { pins?: MapPin[]; error?: string } | null;
      if (cancelled?.()) return;
      if (!response.ok || !payload) {
        setError("The map could not be loaded.");
        return;
      }
      setPins(Array.isArray(payload.pins) ? payload.pins : []);
      setError(payload.error ?? "");
      setReady(true);
    } catch {
      if (cancelled?.()) return;
      setError("The map could not be loaded.");
      setReady(true);
    }
  }

  useEffect(() => {
    let cancel = false;
    void loadPins(() => cancel);
    return () => {
      cancel = true;
    };
  }, []);

  useLiveCatalog(() => {
    void loadPins();
  });

  const visible = useMemo(() => {
    const today = miamiCalendarDate();
    return applyExperienceFilters(pins, {
      category,
      dateFilter,
      priceMin,
      priceMax,
      vibe,
      today,
      weekend: weekendRange(),
    });
  }, [pins, category, dateFilter, priceMin, priceMax, vibe]);

  useEffect(() => {
    if (!requested || pins.length === 0 || focusedRequest.current === requested) return;
    focusedRequest.current = requested;
    const pin = pins.find((item) => item.id === requested);
    if (!pin) return;
    setCategory("all");
    setDateFilter("all");
    setPriceMin(0);
    setPriceMax(5000);
    setVibe("all");
    setSelectedId(requested);
    setFocus({ latitude: pin.latitude, longitude: pin.longitude, token: 1 });
  }, [pins, requested]);

  useEffect(() => {
    if (selectedId && visible.some((pin) => pin.id === selectedId)) return;
    setSelectedId(visible[0]?.id ?? null);
  }, [visible, selectedId]);

  useEffect(() => {
    const scroller = rail.current;
    const node = scroller?.querySelector<HTMLElement>(`[data-pin="${selectedId}"]`);
    if (!scroller || !node) return;
    scrolling.current = true;
    const left = node.offsetLeft - (scroller.clientWidth - node.offsetWidth) / 2;
    scroller.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    const timer = window.setTimeout(() => {
      scrolling.current = false;
    }, 450);
    return () => window.clearTimeout(timer);
  }, [selectedId]);

  function selectPin(id: string) {
    setSelectedId(id);
    const pin = pinsRef.current.find((item) => item.id === id);
    if (!pin) return;
    setFocus({ latitude: pin.latitude, longitude: pin.longitude, token: Date.now() });
  }

  function locate() {
    setLocateError("");
    if (!navigator.geolocation) {
      setLocateError("Location is not available in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setUserLocation(next);
        setFocus({ ...next, token: Date.now() });
      },
      (error) => {
        setLocateError(error.code === error.PERMISSION_DENIED ? "Location permission was denied." : "Location is unavailable.");
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  }

  const requestedMissing = ready && !error && Boolean(requested) && !pins.some((pin) => pin.id === requested);
  const selectedPin = visible.find((pin) => pin.id === selectedId) ?? null;
  const eventsHere = useMemo(() => {
    if (!selectedPin) return [];
    const cluster = clusterMapPins(visible).find((group) => group.pins.some((pin) => pin.id === selectedPin.id));
    const events = cluster?.pins.filter((pin) => pin.kind === "event") ?? [];
    return events.length > 1 ? events : [];
  }, [selectedPin, visible]);

  function moveSelection(direction: 1 | -1) {
    const index = visible.findIndex((pin) => pin.id === selectedId);
    const next = visible[index + direction];
    if (next) setSelectedId(next.id);
  }

  return (
    <main
      className="relative h-dvh overflow-hidden bg-[#070B14] text-[#F6F1E7]"
      style={{ height: "100dvh" }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") moveSelection(1);
        if (event.key === "ArrowLeft") moveSelection(-1);
      }}
    >
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 px-3 pt-[max(0.4rem,env(safe-area-inset-top))]">
        <div className="pointer-events-auto flex items-center justify-between">
          <button type="button" onClick={() => router.push("/discover")} className="flex h-11 w-11 items-center justify-center text-white" aria-label="Back to Discover">
            <span aria-hidden className="text-2xl leading-none">‹</span>
          </button>
          <h1 className="text-[17px] font-semibold">Map</h1>
          <button type="button" onClick={() => setFiltersOpen(true)} className="flex h-11 w-11 items-center justify-center text-white" aria-label="Filter map">
            <SlidersHorizontal size={18} />
          </button>
        </div>
        <div className="pointer-events-auto mt-2 flex max-w-full gap-2 overflow-x-auto overflow-y-hidden pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="toolbar" aria-label="Map categories">
          {CATEGORIES.map((item) => {
            const Icon = "icon" in item ? item.icon : null;
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(item.id)}
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                style={active ? { background: "#FF1478", color: "#fff" } : { background: "rgba(20,18,28,0.92)", color: "rgba(255,255,255,0.85)" }}
              >
                {Icon ? <Icon size={14} color={active ? "#fff" : "#FF4FA3"} aria-hidden /> : null}
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {!ready ? <div className="h-full animate-pulse bg-[#10182a]" aria-label="Loading map" /> : null}
      {ready && error && pins.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center px-6 text-center">
          <p className="text-sm font-semibold">The map could not be loaded.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-4 h-11 rounded-full bg-white px-5 text-sm font-semibold text-[#09090D]">Try again</button>
        </div>
      ) : null}
      {ready && !(error && pins.length === 0) ? (
        <MapCanvas
          pins={visible}
          selectedId={selectedId}
          focus={focus}
          userLocation={userLocation}
          directionsHref={selectedPin ? directionsUrl(selectedPin) : null}
          onSelect={selectPin}
          onLocate={locate}
          locateError={locateError}
        />
      ) : null}
      {requestedMissing ? (
        <p className="pointer-events-none absolute inset-x-4 z-20 rounded-2xl border border-white/10 bg-[#0C1018]/95 px-4 py-3 text-sm font-semibold" style={{ top: 124, lineHeight: 1.35 }}>
          This listing has no stored location, so it is not on the map.
        </p>
      ) : null}
      {ready && !error && visible.length === 0 ? (
        <p
          className="z-20 rounded-2xl border border-white/10 bg-[#0C1018]/95 px-4 py-4 text-sm font-semibold"
          style={{ position: "absolute", left: 16, right: 16, bottom: 96, zIndex: 20, lineHeight: 1.35 }}
        >
          Nothing with a stored location matches these filters.
        </p>
      ) : null}

      {eventsHere.length > 1 ? (
        <div
          className="z-20 flex max-w-full gap-2 overflow-x-auto overflow-y-hidden px-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ position: "absolute", left: 0, right: 0, bottom: "calc(156px + max(12px, env(safe-area-inset-bottom)))" }}
          aria-label={`Events at ${eventsHere[0]?.venueName ?? "this venue"}`}
        >
          {eventsHere.map((pin) => {
            const active = pin.id === selectedId;
            return (
              <button
                key={pin.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectPin(pin.id)}
                className="flex h-11 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold"
                style={active ? { background: "#FF1478", color: "#fff" } : { background: "rgba(20,18,28,0.92)", color: "rgba(255,255,255,0.88)", border: "1px solid rgba(255,79,163,0.35)" }}
              >
                {pin.name}
              </button>
            );
          })}
        </div>
      ) : null}

      {visible.length > 0 ? (
        <div
          ref={rail}
          className="z-20 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ position: "absolute", left: 0, right: 0, bottom: "max(12px, env(safe-area-inset-bottom))" }}
          aria-label="Experiences on the map"
          onScroll={(event) => {
            if (scrolling.current) return;
            const scroller = event.currentTarget;
            const cards = [...scroller.querySelectorAll<HTMLElement>("[data-pin]")];
            const center = scroller.scrollLeft + scroller.clientWidth / 2;
            const current = cards.reduce((best, card) => {
              const mid = card.offsetLeft + card.offsetWidth / 2;
              return Math.abs(mid - center) < Math.abs(best.mid - center) ? { id: card.dataset.pin ?? "", mid } : best;
            }, { id: "", mid: Number.POSITIVE_INFINITY });
            if (current.id && current.id !== selectedId) selectPin(current.id);
          }}
        >
          {visible.map((pin) => (
            <MapEventCard key={pin.id} pin={pin} selected={pin.id === selectedId} onSelect={() => selectPin(pin.id)} />
          ))}
        </div>
      ) : null}

      {filtersOpen ? (
        <FilterSheet
          initial={{ category, dateFilter, priceMin, priceMax, vibe }}
          onApply={(next) => {
            setCategory(next.category);
            setDateFilter(next.dateFilter);
            setPriceMin(next.priceMin);
            setPriceMax(next.priceMax);
            setVibe(next.vibe);
            setFiltersOpen(false);
          }}
          onClose={() => setFiltersOpen(false)}
        />
      ) : null}
    </main>
  );
}

function MapEventCard({ pin, selected, onSelect }: { pin: MapPin; selected: boolean; onSelect: () => void }) {
  const sheet = sheetModel(pin);
  const when = pinWhen(pin.startsAt);
  const detail = pin.kind === "venue"
    ? pin.address
    : [when, pin.venueName].filter(Boolean).join(" · ");
  return (
    <article
      data-pin={pin.id}
      className="wm-map-card shrink-0 snap-center border"
      style={{
        display: "grid",
        gridTemplateColumns: "92px minmax(0, 1fr)",
        columnGap: 12,
        alignItems: "center",
        width: "min(88vw, 360px)",
        minHeight: 116,
        padding: 10,
        borderRadius: 22,
        background: "rgba(20,18,28,0.95)",
        borderColor: selected ? "rgba(255,79,163,0.7)" : "rgba(255,255,255,0.1)",
        boxShadow: "0 16px 40px rgba(0,0,0,0.45)",
      }}
    >
      <button type="button" onClick={onSelect} className="wm-map-photo" style={{ position: "relative", height: 92, width: 92, minHeight: 92, minWidth: 92, overflow: "hidden", borderRadius: 16, background: "#111115" }} aria-label={pin.name}>
        <PhotoFallback src={pin.imageUrl} alt={pin.imageUrl ? pin.name : ""} label={pin.venueName} tone={photoTone(pin.category)} hideLabel eager />
      </button>
      <div className="min-w-0 overflow-hidden">
        <h2 className="truncate text-[15px] font-semibold leading-5">{pin.name}</h2>
        <p className="mt-0.5 truncate text-[12px] leading-4 text-white/55">{detail}</p>
        {sheet.priceLabel ? <p className="mt-1 truncate text-[15px] font-semibold leading-5">{sheet.priceLabel}</p> : null}
        <Link href={sheet.href} className="mt-1.5 inline-flex h-11 max-w-full items-center truncate rounded-full bg-[#FF1478] px-4 text-[13px] font-semibold whitespace-nowrap text-white">
          {sheet.primaryLabel}
        </Link>
      </div>
    </article>
  );
}

function FilterSheet({
  initial,
  onApply,
  onClose,
}: {
  initial: DraftFilters;
  onApply: (next: DraftFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{ position: "absolute", inset: 0, zIndex: 40, display: "flex", alignItems: "flex-end", background: "rgba(0,0,0,0.55)" }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="filter-map-title"
        className="overflow-y-auto border border-white/10 text-[#F6F1E7]"
        style={{ width: "100%", maxHeight: "88dvh", overflowY: "auto", borderRadius: "28px 28px 0 0", background: "#141226", padding: "16px 16px max(20px, env(safe-area-inset-bottom))" }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="filter-map-title" className="min-w-0 truncate text-[22px] font-semibold">Filter Map</h2>
          <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10" aria-label="Close filters">
            <X size={16} />
          </button>
        </div>
        <p className="text-sm font-semibold">Experience Type</p>
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {CATEGORIES.map((item) => {
            const Icon = "icon" in item ? item.icon : null;
            const active = draft.category === item.id;
            return (
              <button key={item.id} type="button" aria-pressed={active} onClick={() => setDraft((current) => ({ ...current, category: item.id }))} className="flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold" style={active ? { background: "#FF1478", color: "#fff" } : { background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.75)" }}>
                {Icon ? <Icon size={14} color={active ? "#fff" : "#FF4FA3"} aria-hidden /> : null}
                {item.label}
              </button>
            );
          })}
        </div>
        <label className="mt-5 block text-sm font-semibold" htmlFor="map-date">Date</label>
        <div className="relative mt-2">
          <Calendar size={16} color="#FF4FA3" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
          <select id="map-date" value={draft.dateFilter} onChange={(event) => setDraft((current) => ({ ...current, dateFilter: event.target.value as MapDateFilter }))} className="h-12 w-full rounded-2xl border border-white/10 pl-10 pr-3 text-sm" style={{ background: "#0e0c16", color: "#F6F1E7" }}>
            <option value="all">Any date</option>
            <option value="tonight">Tonight</option>
            <option value="weekend">This Weekend</option>
          </select>
        </div>
        <div className="mt-5 flex items-center justify-between gap-3 text-sm font-semibold">
          <span className="shrink-0">Price Range</span>
          <span className="min-w-0 truncate text-right text-white/70">{draft.priceMin === 0 && draft.priceMax === 5000 ? "$0 – $5,000+" : `$${draft.priceMin.toLocaleString("en-US")} – $${draft.priceMax.toLocaleString("en-US")}${draft.priceMax === 5000 ? "+" : ""}`}</span>
        </div>
        <DualPrice min={draft.priceMin} max={draft.priceMax} onChange={(min, max) => setDraft((current) => ({ ...current, priceMin: min, priceMax: max }))} />
        <p className="mt-5 text-sm font-semibold">Vibe</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {([
            ["high", "High Energy"],
            ["upscale", "Upscale"],
            ["chill", "Chill"],
            ["exclusive", "Exclusive"],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={draft.vibe === id} onClick={() => setDraft((current) => ({ ...current, vibe: current.vibe === id ? "all" : id }))} className="h-11 rounded-full px-4 text-[13px] font-semibold" style={draft.vibe === id ? { background: "#FF1478", color: "#fff" } : { background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.75)" }}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => onApply(draft)} className="mt-6 flex h-12 w-full items-center justify-center rounded-full text-sm font-semibold text-white" style={{ background: "#FF1478" }}>
          Apply Filters
        </button>
      </section>
    </div>
  );
}

function DualPrice({ min, max, onChange }: { min: number; max: number; onChange: (min: number, max: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<"min" | "max" | null>(null);
  const left = (min / 5000) * 100;
  const right = (max / 5000) * 100;

  function valueAt(clientX: number) {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round((ratio * 5000) / 50) * 50;
  }

  function pointerDown(which: "min" | "max") {
    return (event: ReactPointerEvent<HTMLButtonElement>) => {
      drag.current = which;
      event.currentTarget.setPointerCapture(event.pointerId);
    };
  }

  function pointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    const value = valueAt(event.clientX);
    if (drag.current === "min") onChange(Math.min(value, max), max);
    else onChange(min, Math.max(value, min));
  }

  function pointerUp() {
    drag.current = null;
  }

  const thumb = "absolute top-1/2 z-10 h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 rounded-full border-0 shadow";
  return (
    <div ref={track} className="relative mt-4 h-8">
      <div className="pointer-events-none absolute top-1/2 right-0 left-0 h-1 -translate-y-1/2 rounded-full" style={{ background: "rgba(255,255,255,0.16)" }} />
      <div className="pointer-events-none absolute top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ left: `${left}%`, right: `${100 - right}%`, background: "#FF1478" }} />
      <button type="button" aria-label="Minimum price" className={thumb} style={{ left: `${left}%`, width: 22, height: 22, background: "#fff" }} onPointerDown={pointerDown("min")} onPointerMove={pointerMove} onPointerUp={pointerUp} />
      <button type="button" aria-label="Maximum price" className={thumb} style={{ left: `${right}%`, width: 22, height: 22, background: "#fff" }} onPointerDown={pointerDown("max")} onPointerMove={pointerMove} onPointerUp={pointerUp} />
    </div>
  );
}

function pinWhen(startsAt: string | null): string | null {
  if (!startsAt) return null;
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

function photoTone(category: string): PhotoTone {
  if (category === "yacht") return "yacht";
  if (category === "dinner") return "dining";
  if (category === "nightclub" || category === "vip") return "nightlife";
  return "event";
}
