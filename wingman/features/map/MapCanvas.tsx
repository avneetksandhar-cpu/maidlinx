"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import "./street-map.css";

import { clusterFanOffset, clusterMapPins, directionsUrl, MIAMI_CAMERA, type MapPin } from "@/lib/map/pins";
import {
  DEFAULT_CAMERA,
  openingView,
  READABLE_STREET_PAINT,
  SOUTH_FLORIDA_BOUNDS,
  STREET_PADDING,
  STREET_STYLE_URL,
} from "@/lib/map/street-style";
import { LocateFixed } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";

type MapLibreModule = typeof import("maplibre-gl");
type StreetMap = import("maplibre-gl").Map;
type StreetMarker = import("maplibre-gl").Marker;

export type MapFocus = { latitude: number; longitude: number; token: number };

export function MapCanvas({
  pins,
  selectedId,
  focus,
  userLocation,
  directionsHref,
  onSelect,
  onLocate,
  locateError,
}: {
  pins: MapPin[];
  selectedId: string | null;
  focus: MapFocus | null;
  userLocation: { latitude: number; longitude: number } | null;
  directionsHref: string | null;
  onSelect: (id: string) => void;
  onLocate: () => void;
  locateError: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [streetFailed, setStreetFailed] = useState(false);
  const [openCluster, setOpenCluster] = useState<string | null>(null);

  useEffect(() => {
    if (!openCluster) return;
    const stillOpen = clusterMapPins(pins).some(
      (cluster) => cluster.id === openCluster && cluster.pins.some((pin) => pin.id === selectedId),
    );
    if (!stillOpen) setOpenCluster(null);
  }, [openCluster, pins, selectedId]);

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const selectMarker = useCallback((clusterId: string, pinId: string, count: number) => {
    if (count > 1) {
      setOpenCluster((current) => (current === clusterId ? current : clusterId));
    }
    onSelectRef.current(pinId);
  }, []);

  return (
    <div className="relative h-full min-h-[420px] w-full overflow-hidden bg-[#070B14]">
      {streetFailed ? (
        <StoredCoordinatePlot
          pins={pins}
          selectedId={selectedId}
          focus={focus}
          userLocation={userLocation}
          openCluster={openCluster}
          directionsHref={directionsHref}
          onSelect={selectMarker}
          onRetry={() => {
            setStreetFailed(false);
            setAttempt((current) => current + 1);
          }}
        />
      ) : (
        <StreetMap
          key={attempt}
          pins={pins}
          selectedId={selectedId}
          focus={focus}
          userLocation={userLocation}
          openCluster={openCluster}
          onSelect={selectMarker}
          onFail={() => setStreetFailed(true)}
        />
      )}
      <button
        type="button"
        onClick={onLocate}
        className="absolute z-10 flex h-11 w-11 items-center justify-center rounded-full shadow-lg"
        style={{ right: 12, top: 228, color: "#FF4FA3", border: "1px solid rgba(255,79,163,0.5)", background: "rgba(9,9,13,0.92)" }}
        aria-label="Show my location"
      >
        <LocateFixed size={18} color="#FF4FA3" />
      </button>
      {locateError ? (
        <p className="absolute z-10 max-w-[220px] rounded-xl bg-[#09090D]/90 px-3 py-2 text-xs text-white/80" style={{ right: 12, top: 280 }}>
          {locateError}
        </p>
      ) : null}
    </div>
  );
}

function StreetMap({
  pins,
  selectedId,
  focus,
  userLocation,
  openCluster,
  onSelect,
  onFail,
}: {
  pins: MapPin[];
  selectedId: string | null;
  focus: MapFocus | null;
  userLocation: { latitude: number; longitude: number } | null;
  openCluster: string | null;
  onSelect: (clusterId: string, pinId: string, count: number) => void;
  onFail: () => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  const mapRef = useRef<StreetMap | null>(null);
  const libRef = useRef<MapLibreModule | null>(null);
  const markers = useRef<StreetMarker[]>([]);
  const framed = useRef(false);
  const lastFocus = useRef(0);
  const [mapReady, setMapReady] = useState(false);
  const onFailRef = useRef(onFail);
  onFailRef.current = onFail;
  const signature = useMemo(() => pins.map((pin) => `${pin.id}:${pin.latitude}:${pin.longitude}:${pin.category}`).join("|"), [pins]);

  useEffect(() => {
    const container = node.current;
    if (!container) return;
    let cancelled = false;
    let map: StreetMap | null = null;
    let failed = false;
    const fail = () => {
      if (cancelled || failed) return;
      failed = true;
      onFailRef.current();
    };

        void import("maplibre-gl")
      .then((mod) => {
        if (cancelled) return;
        const loaded = mod as MapLibreModule & { default?: MapLibreModule };
        const maplibregl = loaded.default ?? loaded;
        libRef.current = maplibregl;
        try {
          map = new maplibregl.Map({
            container,
            style: STREET_STYLE_URL,
            center: [DEFAULT_CAMERA.longitude, DEFAULT_CAMERA.latitude],
            zoom: DEFAULT_CAMERA.zoom,
            minZoom: 9,
            maxZoom: 16,
            maxBounds: SOUTH_FLORIDA_BOUNDS,
            attributionControl: { compact: true },
            dragRotate: false,
            pitchWithRotate: false,
            touchPitch: false,
            fadeDuration: 0,
            refreshExpiredTiles: false,
          });
        } catch {
          fail();
          return;
        }
        mapRef.current = map;
        map.touchZoomRotate.disableRotation();
        const timer = window.setTimeout(() => {
          if (!cancelled && map && !map.loaded()) fail();
        }, 12000);
        map.on("error", (event) => {
          const error = event.error as { message?: string; status?: number } | undefined;
          const message = String(error?.message ?? "");
          const styleFailed = /style/i.test(message) && (error?.status == null || error.status >= 400);
          if (/webgl/i.test(message) || styleFailed) fail();
        });
        map.on("load", () => {
          window.clearTimeout(timer);
          if (cancelled || !map) return;
          for (const [layer, property, value] of READABLE_STREET_PAINT) {
            try {
              if (map.getLayer(layer)) map.setPaintProperty(layer, property, value);
            } catch {
              /* The public style can drop a layer. Streets still render. */
            }
          }
          try {
            if (map.getLayer("highway_name_other")) map.setLayoutProperty("highway_name_other", "text-size", 13);
          } catch {
            /* Street names keep the style default. */
          }
          map.resize();
          if (!map.getStyle()?.layers?.length) {
            fail();
            return;
          }
          setMapReady(true);
        });
      })
      .catch(() => fail());

    return () => {
      cancelled = true;
      markers.current.forEach((marker) => marker.remove());
      markers.current = [];
      map?.remove();
      mapRef.current = null;
      libRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = libRef.current;
    if (!map || !maplibregl || !mapReady) return;
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
    for (const cluster of clusterMapPins(pins)) {
      const open = cluster.pins.length > 1 && openCluster === cluster.id;
      const members = open ? cluster.pins : [cluster.pins.find((pin) => pin.id === selectedId) ?? cluster.pins[0]];
      members.forEach((pin, index) => {
        const fan = open ? clusterFanOffset(index, cluster.pins.length, fanRadius(cluster.pins.length)) : { x: 0, y: 0 };
        const selected = pin.id === selectedId || (!open && cluster.pins.some((item) => item.id === selectedId));
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.marker = pin.id;
        button.setAttribute("aria-label", open || cluster.pins.length === 1 ? pin.name : `${cluster.pins.length} experiences at ${pin.venueName}`);
        button.setAttribute("aria-pressed", pin.id === selectedId ? "true" : "false");
        button.style.width = "46px";
        button.style.height = "58px";
        button.style.padding = "0";
        button.style.border = "0";
        button.style.background = "transparent";
        button.style.position = "relative";
        const image = document.createElement("img");
        image.src = markerIcon(pin.category, selected);
        image.alt = "";
        image.width = 46;
        image.height = 58;
        image.draggable = false;
        button.appendChild(image);
        if (!open && cluster.pins.length > 1) {
          const badge = document.createElement("span");
          badge.textContent = String(cluster.pins.length);
          badge.style.position = "absolute";
          badge.style.top = "-4px";
          badge.style.right = "-6px";
          badge.style.minWidth = "20px";
          badge.style.height = "20px";
          badge.style.borderRadius = "999px";
          badge.style.background = "#FF1478";
          badge.style.color = "#fff";
          badge.style.fontSize = "10px";
          badge.style.fontWeight = "700";
          badge.style.display = "flex";
          badge.style.alignItems = "center";
          badge.style.justifyContent = "center";
          badge.style.padding = "0 4px";
          button.appendChild(badge);
        }
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          onSelect(cluster.id, pin.id, cluster.pins.length);
        });
        const marker = new maplibregl.Marker({ element: button, anchor: "bottom", offset: [fan.x, fan.y] })
          .setLngLat([cluster.longitude, cluster.latitude])
          .addTo(map);
        marker.getElement().style.zIndex = selected ? "4" : "2";
        markers.current.push(marker);
      });
    }
    if (userLocation) {
      const dot = document.createElement("span");
      dot.setAttribute("aria-label", "Your location");
      dot.style.width = "14px";
      dot.style.height = "14px";
      dot.style.borderRadius = "999px";
      dot.style.background = "#3D8BFF";
      dot.style.border = "2px solid #F6F1E7";
      dot.style.display = "block";
      markers.current.push(
        new maplibregl.Marker({ element: dot, anchor: "center" })
          .setLngLat([userLocation.longitude, userLocation.latitude])
          .addTo(map),
      );
    }
  }, [signature, selectedId, userLocation, onSelect, pins, mapReady, openCluster]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || framed.current || focus) return;
    if (pins.length === 0) return;
    framed.current = true;
    const camera = openingView(pins);
    map.jumpTo({
      center: [camera.longitude, camera.latitude],
      zoom: camera.zoom,
      padding: STREET_PADDING,
    });
  }, [pins, mapReady, focus]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !focus || focus.token === lastFocus.current) return;
    lastFocus.current = focus.token;
    framed.current = true;
    map.easeTo({
      center: [focus.longitude, focus.latitude],
      zoom: Math.max(map.getZoom(), 14),
      padding: STREET_PADDING,
      duration: 450,
    });
  }, [focus, mapReady]);

  function zoomBy(delta: number) {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + delta, padding: STREET_PADDING, duration: 200 });
  }

  return (
    <>
      <div ref={node} className="wm-street-map h-full min-h-[420px] w-full" data-street-map={mapReady ? "ready" : "loading"} aria-label="Street map" />
      <div className="absolute z-10 flex flex-col gap-2" style={{ right: 12, top: 124 }}>
        <button type="button" onClick={() => zoomBy(1)} className="flex h-11 w-11 items-center justify-center rounded-full text-lg font-semibold text-white" style={{ border: "1px solid rgba(255,79,163,0.5)", background: "rgba(9,9,13,0.92)" }} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => zoomBy(-1)} className="flex h-11 w-11 items-center justify-center rounded-full text-lg font-semibold text-white" style={{ border: "1px solid rgba(255,79,163,0.5)", background: "rgba(9,9,13,0.92)" }} aria-label="Zoom out">
          −
        </button>
      </div>
    </>
  );
}

const PIN_GLYPH: Record<string, string> = {
  yacht: "M13 27h20l-3 6H16zm10-15v14M16 20c3-5 11-5 14 0",
  dinner: "M18 13v8c0 2 2 3 5 3s5-1 5-3v-8M23 24v9M18 13v6M23 13v6M28 13v6",
  vip: "M23 12l8 11-8 11-8-11z",
  nightclub: "M14 14h18L23 24v7h5v3H18v-3h5v-7z",
};

function fanRadius(count: number): number {
  if (count <= 1) return 0;
  return Math.max(48, Math.ceil((count * 56) / (2 * Math.PI)));
}

function markerIcon(category: string, selected: boolean): string {
  const ring = selected ? "#F6F1E7" : "#FF4FA3";
  const glyph = PIN_GLYPH[category] ?? PIN_GLYPH.nightclub;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="46" height="58" viewBox="0 0 46 58"><path d="M23 56c9-13 16-22 16-33a16 16 0 1 0-32 0c0 11 7 20 16 33z" fill="#09090B" stroke="${ring}" stroke-width="2.5"/><g transform="translate(0 -2)" fill="none" stroke="#FF4FA3" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${glyph}"/></g></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

type PlotView = { latitude: number; longitude: number; span: number };

const MIAMI_SPAN = 0.28;

function StoredCoordinatePlot({
  pins,
  selectedId,
  focus,
  userLocation,
  openCluster,
  directionsHref,
  onSelect,
  onRetry,
}: {
  pins: MapPin[];
  selectedId: string | null;
  focus: MapFocus | null;
  userLocation: { latitude: number; longitude: number } | null;
  openCluster: string | null;
  directionsHref: string | null;
  onSelect: (clusterId: string, pinId: string, count: number) => void;
  onRetry: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 390, height: 700 });
  const [view, setView] = useState<PlotView>({
    latitude: MIAMI_CAMERA.latitude,
    longitude: MIAMI_CAMERA.longitude,
    span: MIAMI_SPAN,
  });
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; latitude: number; longitude: number } | null>(null);
  const pinch = useRef<{ distance: number; span: number } | null>(null);
  const lastFocus = useRef(0);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => setSize({ width: Math.max(1, node.clientWidth), height: Math.max(1, node.clientHeight) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!focus || focus.token === lastFocus.current) return;
    lastFocus.current = focus.token;
    setView((current) => ({ ...current, latitude: focus.latitude, longitude: focus.longitude }));
  }, [focus]);

  function zoomBy(factor: number) {
    setView((current) => ({ ...current, span: clampSpan(current.span / factor) }));
  }

  function pointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      drag.current = { x: event.clientX, y: event.clientY, latitude: view.latitude, longitude: view.longitude };
    }
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), span: view.span };
    }
  }

  function pointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const span = clampSpan(pinch.current.span * (pinch.current.distance / distance));
      setView((current) => ({ ...current, span }));
      return;
    }
    if (!drag.current) return;
    const degPerPx = viewRef.current.span / size.width;
    setView((current) => ({
      ...current,
      longitude: drag.current!.longitude - (event.clientX - drag.current!.x) * degPerPx,
      latitude: drag.current!.latitude + (event.clientY - drag.current!.y) * degPerPx,
    }));
  }

  function pointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) drag.current = null;
  }

  function onWheel(event: ReactWheelEvent<HTMLDivElement>) {
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15);
  }

  return (
    <div ref={frame} className="relative h-full min-h-[420px] w-full overflow-hidden bg-[radial-gradient(120%_80%_at_70%_20%,rgba(61,139,255,0.16),transparent_42%),linear-gradient(180deg,#10192a_0%,#070B14_70%)]">
      <div className="absolute inset-x-3 z-10 flex items-center gap-2 rounded-2xl border border-white/10 bg-[#09090D]/88 px-3 py-2" style={{ top: 124 }}>
        <p className="min-w-0 flex-1 text-xs leading-5 text-white/75">Street map is unavailable. Choose a venue below for directions.</p>
        <button type="button" onClick={onRetry} className="flex h-11 shrink-0 items-center rounded-full bg-white px-3 text-xs font-semibold text-[#09090D]">
          Try again
        </button>
        {directionsHref ? (
          <a href={directionsHref} target="_blank" rel="noreferrer" className="flex h-11 shrink-0 items-center rounded-full px-3 text-xs font-semibold text-white" style={{ border: "1px solid rgba(255,79,163,0.55)" }}>
            Directions
          </a>
        ) : null}
      </div>
      <div
        className="absolute inset-0 touch-none"
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
        onWheel={onWheel}
      >
        {clusterMapPins(pins).map((cluster) => {
          const point = project(cluster.latitude, cluster.longitude, view, size);
          const open = cluster.pins.length > 1 && openCluster === cluster.id;
          const members = open ? cluster.pins : [cluster.pins.find((pin) => pin.id === selectedId) ?? cluster.pins[0]];
          return members.map((pin, index) => {
            const fan = open ? clusterFanOffset(index, cluster.pins.length, fanRadius(cluster.pins.length)) : { x: 0, y: 0 };
            const selected = pin.id === selectedId || (!open && cluster.pins.some((item) => item.id === selectedId));
            return (
              <button
                key={pin.id}
                type="button"
                data-marker={pin.id}
                onClick={() => onSelect(cluster.id, pin.id, cluster.pins.length)}
                aria-label={open || cluster.pins.length === 1 ? pin.name : `${cluster.pins.length} experiences at ${pin.venueName}`}
                aria-pressed={pin.id === selectedId}
                className="absolute z-10 flex h-11 w-11 items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF4FA3]"
                style={{ left: point.x, top: point.y, transform: `translate(calc(-50% + ${fan.x}px), calc(-100% + ${fan.y}px))` }}
              >
                <img src={markerIcon(pin.category, selected)} alt="" width={46} height={58} />
                {!open && cluster.pins.length > 1 ? (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF1478] px-1 text-[10px] font-bold text-white">
                    {cluster.pins.length}
                  </span>
                ) : null}
              </button>
            );
          });
        })}
        {userLocation ? (
          <span
            className="absolute z-10 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#3D8BFF]"
            style={projectStyle(userLocation.latitude, userLocation.longitude, view, size)}
            aria-label="Your location"
          />
        ) : null}
      </div>
      <ul className="absolute inset-x-3 z-10 max-h-[38%] space-y-2 overflow-y-auto" style={{ bottom: 12 }} aria-label="Venues">
        {pins.map((pin) => {
          const href = directionsUrl(pin);
          return (
            <li key={pin.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#09090D]/92 px-3 py-2">
              <button type="button" onClick={() => onSelect(pin.id, pin.id, 1)} className="min-w-0 truncate text-left text-sm font-semibold text-white">
                {pin.venueName || pin.name}
              </button>
              {href ? (
                <a href={href} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-semibold text-[#FF6FA6]">
                  Directions
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="absolute z-10 flex flex-col gap-2" style={{ left: 12, top: 188 }}>
        <button type="button" onClick={() => zoomBy(1.25)} className="flex h-11 w-11 items-center justify-center rounded-full text-lg font-semibold text-white" style={{ border: "1px solid rgba(255,79,163,0.5)", background: "rgba(9,9,13,0.92)" }} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => zoomBy(0.8)} className="flex h-11 w-11 items-center justify-center rounded-full text-lg font-semibold text-white" style={{ border: "1px solid rgba(255,79,163,0.5)", background: "rgba(9,9,13,0.92)" }} aria-label="Zoom out">
          −
        </button>
      </div>
    </div>
  );
}

function clampSpan(span: number): number {
  return Math.min(1.2, Math.max(0.02, span));
}

function project(
  latitude: number,
  longitude: number,
  view: PlotView,
  size: { width: number; height: number },
) {
  const degPerPx = view.span / size.width;
  return {
    x: size.width / 2 + (longitude - view.longitude) / degPerPx,
    y: size.height / 2 - (latitude - view.latitude) / degPerPx,
  };
}

function projectStyle(
  latitude: number,
  longitude: number,
  view: PlotView,
  size: { width: number; height: number },
) {
  const point = project(latitude, longitude, view, size);
  return { left: point.x, top: point.y };
}
