"use client";

import { useKeyboardInset } from "@/components/ui/useKeyboardInset";
import { PhotoFallback, type PhotoTone } from "@/components/ui/PhotoFallback";
import {
  normalizePlaceCategories,
  placeCategoriesFromLegacy,
  VENUE_PLACE_CATEGORIES,
  VENUE_PLACE_CATEGORY_LABEL,
  type VenuePlaceCategory,
} from "@/lib/admin/venue-categories";
import { categoryRate, customTotalCents, presentListingPrice } from "@/lib/catalog/pricing";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { fixedPartySize } from "@/lib/catalog/party-size";
import { nextUploadSeq } from "@/lib/storage/photo-generation";
import { isoToEasternTime } from "@/lib/events/phase2";
import { ListingSwitch } from "@/features/admin/PhoneAdminChrome";
import { listingMiamiDate, miamiCardWhen, miamiDay, phoneEventStatus } from "@/features/admin/mobile-event-format";
import { Camera, ChevronDown, Pencil, Search, Trash2, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Row = Record<string, unknown>;
type EditorTarget = { kind: "venue" | "event"; id: string | null };
type PendingDelete = { kind: "venue" | "event"; id: string; name: string; linked: number };

const inputClass =
  "h-12 w-full rounded-xl border border-white/10 bg-[#082E58] px-3 text-[16px] text-white outline-none placeholder:text-white/30 focus:border-[#3EC6FF]";

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

function photoSrc(value: unknown): string {
  const raw = str(value).trim();
  if (!raw || raw.startsWith("data:")) return "";
  if (raw.startsWith("http") || raw.startsWith("/photos/")) return raw;
  return "";
}

function venueCategory(venue: Row): VenuePlaceCategory {
  return normalizePlaceCategories(venue.place_categories)[0] ?? placeCategoriesFromLegacy(str(venue.place_category))[0] ?? "nightclub";
}

function fareSlug(category: string): "nightclub" | "dinner" | "yacht" | null {
  if (category === "yacht") return "yacht";
  if (category === "restaurant" || category === "dinner_party" || category === "dinner" || category === "dining") return "dinner";
  if (category === "nightclub" || category === "lounge" || category === "nightlife") return "nightclub";
  return null;
}

function experienceForVenue(category: VenuePlaceCategory): string {
  if (category === "restaurant" || category === "dinner_party") return "dinner";
  if (category === "yacht") return "yacht";
  return "nightclub";
}

function dollarsText(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents) || cents < 1) return "";
  const amount = cents / 100;
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function venuePriceText(category: string): string {
  return dollarsText(categoryRate(fareSlug(category))?.cents ?? null);
}

function venueDollars(category: string): string {
  const rate = categoryRate(fareSlug(category));
  return rate ? String(rate.cents / 100) : "";
}

function venueGuests(category: string): string {
  const slug = fareSlug(category);
  if (fixedPartySize(slug) === 1) return "1";
  if (slug === "dinner") return "2";
  return "2";
}

function eventPresented(event: Row) {
  const slug = str(event.experience_category);
  const raw = event.experience_price_cents == null ? null : Number(event.experience_price_cents);
  return presentListingPrice({
    slug,
    experiencePriceCents: Number.isFinite(raw) ? raw : null,
    priceType: event.price_type,
    maxGuests: event.max_guests == null ? 2 : Number(event.max_guests),
  });
}

const catalogBySlug: Record<string, number> = {};

function eventPriceText(event: Row): string {
  const slug = str(event.experience_category);
  const raw = event.experience_price_cents == null ? null : Number(event.experience_price_cents);
  const locked = event.admin_locked_fields;
  const fare = slug === "nightlife" ? "nightclub" : slug;
  return dollarsText(
    presentListingPrice({
      slug,
      experiencePriceCents: Number.isFinite(raw) ? raw : null,
      priceType: event.price_type,
      maxGuests: event.max_guests == null ? 2 : Number(event.max_guests),
      catalogPriceCents: catalogBySlug[fare] ?? null,
      explicitOverride: Array.isArray(locked) && locked.includes("experiencePrice"),
    }).cents,
  );
}

function eventDollars(event: Row): string {
  const presented = eventPresented(event);
  return presented.cents ? String(presented.cents / 100) : "";
}

function guestPhrase(event: Row): string {
  const slug = str(event.experience_category);
  const fixed = fixedPartySize(slug);
  if (fixed === 1) return "1 guest";
  const max = event.max_guests == null ? 2 : Number(event.max_guests);
  if (!Number.isFinite(max) || max <= 1) return "1 guest";
  return max === 2 ? "up to 2 guests" : `${max} guests`;
}

function toneFor(category: string): PhotoTone {
  if (category === "yacht") return "yacht";
  if (category === "restaurant" || category === "dinner_party" || category === "dinner" || category === "dining") return "dining";
  return "nightlife";
}

function venuePhoto(venue: Row | undefined): string {
  if (!venue) return "";
  return photoSrc(venue.card_photo_url) || photoSrc(venue.hero_photo_url);
}

function eventPhoto(event: Row, venues: Row[]): string {
  const own = photoSrc(event.image_url);
  if (own) return own;
  return venuePhoto(venues.find((venue) => str(venue.id) === str(event.venue_id)));
}

function hiddenEvent(event: Row): boolean {
  if (event.hidden_at || event.archived === true) return true;
  const status = str(event.discovery_status);
  return status === "cancelled" || status === "expired";
}

function venueStatus(venue: Row): "Published" | "Draft" | "Archived" {
  if (venue.archived_at) return "Archived";
  if (venue.directory_active === false) return "Draft";
  return "Published";
}

function upcomingFriday(): string {
  for (let offset = 0; offset < 14; offset += 1) {
    const probe = new Date(Date.now() + offset * 86_400_000);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(probe);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    if (get("weekday") === "Fri") return `${get("year")}-${get("month")}-${get("day")}`;
  }
  return miamiDay(new Date());
}

function submitIntent(formEvent: FormEvent<HTMLFormElement>): "draft" | "publish" {
  const submitter = (formEvent.nativeEvent as SubmitEvent).submitter;
  return submitter instanceof HTMLButtonElement && submitter.value === "draft" ? "draft" : "publish";
}

function eventIsLive(event: Row | null): boolean {
  if (!event || hiddenEvent(event)) return false;
  const status = str(event.discovery_status);
  return status === "discovery_ready" || status === "bookable";
}

function chosenPhoto(id: string, fallback: File | null): File | null {
  const input = document.getElementById(id);
  if (input instanceof HTMLInputElement && input.files?.[0]) return input.files[0];
  return fallback;
}

const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif";
const photoUploads = new Map<string, XMLHttpRequest>();

function photoFileError(file: File): string {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  const heic = type.includes("heic") || type.includes("heif") || name.endsWith(".heic") || name.endsWith(".heif");
  const raster = type === "" || type === "image/jpeg" || type === "image/jpg" || type === "image/png" || type === "image/webp";
  if (!heic && !raster) return "Use a JPEG, PNG, WebP, or iPhone HEIC photo.";
  if (file.size > 20 * 1024 * 1024) return "This photo is too large. The limit is 20 MB.";
  return "";
}

function postForm(url: string, body: FormData, onProgress: (pct: number) => void, key: string): Promise<Record<string, unknown>> {
  photoUploads.get(key)?.abort();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    photoUploads.set(key, xhr);
    xhr.open("POST", url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onabort = () => {
      if (photoUploads.get(key) === xhr) photoUploads.delete(key);
      reject(new Error("aborted"));
    };
    xhr.onerror = () => {
      if (photoUploads.get(key) === xhr) photoUploads.delete(key);
      reject(new Error("The photo did not upload. Check your connection and try again."));
    };
    xhr.onload = () => {
      if (photoUploads.get(key) === xhr) photoUploads.delete(key);
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        payload = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && !payload.error) {
        onProgress(100);
        resolve(payload);
        return;
      }
      reject(new Error(str(payload.error) || "The photo did not upload."));
    };
    xhr.send(body);
  });
}

function matchesQuery(query: string, parts: Array<unknown>): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return parts.some((part) => str(part).toLowerCase().includes(needle));
}

/** Phone listing manager. Venues swipe; events stack. Pencil opens the same editor used to add. */
export function PhoneDiscoverListings({ mode = "all" }: { mode?: "all" | "venues" } = {}) {
  const params = useSearchParams();
  const venueScrollerRef = useRef<HTMLDivElement>(null);
  const openedFromUrl = useRef(false);
  const placeRef = useRef({ y: 0, x: 0 });
  const returning = useRef(false);
  const [venues, setVenues] = useState<Row[] | null>(null);
  const [events, setEvents] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [busy, setBusy] = useState(false);
  const [eventFilter, setEventFilter] = useState<"upcoming" | "drafts" | "past">("upcoming");
  const [, setCatalogTick] = useState(0);
  useLiveCatalog(() => {
    void fetch("/api/catalog", { cache: "no-store" })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload: { products?: Array<{ slug?: string; priceCents?: number }> } | null) => {
        if (!payload) return;
        for (const key of Object.keys(catalogBySlug)) delete catalogBySlug[key];
        for (const product of payload.products ?? []) {
          if (product.slug && product.priceCents) catalogBySlug[product.slug] = Number(product.priceCents);
        }
        setCatalogTick((tick) => tick + 1);
      })
      .catch(() => undefined);
  });

  async function reload() {
    const [eventsResponse, directoryResponse] = await Promise.all([
      fetch("/api/operator/events", { cache: "no-store" }),
      fetch("/api/operator/directory", { cache: "no-store" }),
    ]);
    if (eventsResponse.status === 401 || eventsResponse.status === 403 || directoryResponse.status === 401 || directoryResponse.status === 403) {
      throw new Error("Sign in as a Wingman admin.");
    }
    if (!eventsResponse.ok || !directoryResponse.ok) throw new Error("Listings could not load.");
    const eventsPayload = (await eventsResponse.json()) as { events?: Row[] };
    const directoryPayload = (await directoryResponse.json()) as { venues?: Row[] };
    const catalogResponse = await fetch("/api/catalog", { cache: "no-store" });
    if (catalogResponse.ok) {
      const catalog = (await catalogResponse.json()) as { products?: Array<{ slug?: string; priceCents?: number }> };
      for (const key of Object.keys(catalogBySlug)) delete catalogBySlug[key];
      for (const product of catalog.products ?? []) {
        if (product.slug && product.priceCents) catalogBySlug[product.slug] = Number(product.priceCents);
      }
    }
    setEvents(Array.isArray(eventsPayload.events) ? eventsPayload.events : []);
    setVenues(Array.isArray(directoryPayload.venues) ? directoryPayload.venues : []);
  }

  useEffect(() => {
    let cancelled = false;
    void reload().catch((reason) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : "Listings could not load.");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (openedFromUrl.current || !venues || !events) return;
    const add = params.get("add");
    const edit = params.get("edit");
    if (add === "venue" || (mode === "venues" && add === "1")) {
      openedFromUrl.current = true;
      setEditor({ kind: "venue", id: null });
      return;
    }
    if (add === "event" && mode !== "venues") {
      openedFromUrl.current = true;
      setEditor({ kind: "event", id: null });
      return;
    }
    if (edit && events.some((event) => str(event.id) === edit)) {
      openedFromUrl.current = true;
      setEditor({ kind: "event", id: edit });
    }
  }, [venues, events, params, mode]);

  function rememberPlace() {
    placeRef.current = { y: window.scrollY, x: venueScrollerRef.current?.scrollLeft ?? 0 };
    returning.current = true;
  }

  useLayoutEffect(() => {
    if (!returning.current) return;
    const saved = placeRef.current;
    window.scrollTo(0, saved.y);
    if (venueScrollerRef.current) venueScrollerRef.current.scrollLeft = saved.x;
  }, [venues, events, editor, pendingDelete]);

  function releasePlace() {
    window.setTimeout(() => {
      returning.current = false;
    }, 800);
  }

  const visibleVenues = useMemo(() => {
    return (venues ?? []).filter((venue) => {
      const status = venueStatus(venue);
      if (status === "Archived" && !query.trim()) return false;
      const category = venueCategory(venue);
      return matchesQuery(query, [
        venue.name,
        VENUE_PLACE_CATEGORY_LABEL[category],
        venue.neighborhood,
        venue.area,
        venue.address,
        venue.city,
      ]);
    });
  }, [venues, query]);

  const visibleEvents = useMemo(() => {
    const today = miamiDay(new Date());
    return (events ?? [])
      .filter((event) => {
        if (hiddenEvent(event)) return false;
        const date = listingMiamiDate(event.starts_at, event.local_date);
        const draft = !eventIsLive(event);
        const past = Boolean(date) && date < today;
        if (eventFilter === "drafts" && !draft) return false;
        if (eventFilter === "upcoming" && (draft || past)) return false;
        if (eventFilter === "past" && (draft || !past)) return false;
        return matchesQuery(query, [
          event.name,
          event.venue_name,
          event.experience_category,
          event.category,
          event.area,
          miamiCardWhen(event.starts_at, event.local_date, event.local_time_text),
        ]);
      })
      .sort((a, b) => {
        const aDate = listingMiamiDate(a.starts_at, a.local_date);
        const bDate = listingMiamiDate(b.starts_at, b.local_date);
        const aSoon = aDate >= today;
        const bSoon = bDate >= today;
        if (aSoon !== bSoon) return aSoon ? -1 : 1;
        const order = aSoon ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
        return order || str(a.name).localeCompare(str(b.name));
      });
  }, [events, query, eventFilter]);

  async function duplicateEvent(id: string, name: string) {
    setBusy(true);
    setError("");
    rememberPlace();
    try {
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "duplicate", eventId: id }),
      });
      const payload = await readJson(response);
      if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not duplicate this event.");
      await reload();
      setNotice(`${name} was copied as a private draft.`);
      setEventFilter("drafts");
      releasePlace();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not duplicate this event.");
    } finally {
      setBusy(false);
    }
  }

  function openEditor(next: EditorTarget) {
    rememberPlace();
    setNotice("");
    setError("");
    setEditor(next);
  }

  async function afterSave() {
    returning.current = true;
    await reload();
    setEditor(null);
    setNotice("Saved. Published changes appear in the app.");
    releasePlace();
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    setError("");
    rememberPlace();
    const target = pendingDelete;
    try {
      if (target.kind === "venue") {
        const response = await fetch("/api/operator/directory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "archive", id: target.id }),
        });
        const payload = await readJson(response);
        if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not hide this listing.");
      } else {
        const response = await fetch("/api/operator/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "archive", eventId: target.id }),
        });
        const payload = await readJson(response);
        if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not archive this listing.");
      }
      setPendingDelete(null);
      await reload();
      setNotice(`${target.name} is hidden. Bookings and payments are unchanged.`);
      releasePlace();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not hide this listing.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto min-h-dvh w-full max-w-[920px] overflow-x-hidden bg-transparent pb-8 text-[#F7F4EF]" data-admin-discover>
      <ListingSwitch />
      <div className="flex items-center justify-between gap-3 px-4 pt-4">
        <h1 className="text-[28px] font-semibold leading-none tracking-[-0.03em]">{mode === "venues" ? "Venues" : "Events"}</h1>
        {mode === "venues" ? (
          <button
            type="button"
            onClick={() => openEditor({ kind: "venue", id: null })}
            className="inline-flex h-11 shrink-0 items-center rounded-full bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-3.5 text-[13px] font-semibold text-white"
          >
            + Add Venue
          </button>
        ) : null}
      </div>
      <div className="relative mt-4 px-4">
        <Search className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={mode === "venues" ? "Search venues" : "Search listings"}
          aria-label="Search listings"
          className="h-11 w-full rounded-xl border border-white/10 bg-[#0A3E72] pl-10 pr-3 text-[16px] outline-none placeholder:text-white/35 focus:border-[#3EC6FF]"
        />
      </div>
      {error ? <p className="mx-4 mt-3 text-sm text-rose-200">{error}</p> : null}
      {notice ? <p className="mx-4 mt-3 text-sm text-white/70">{notice}</p> : null}
      {!venues && !error ? <p className="px-4 pt-6 text-sm text-white/45">Loading listings…</p> : null}

      <section className="wm-venue-band mt-5" aria-labelledby="admin-venues-heading">
        <div className={`flex items-center justify-between gap-3 px-4 ${mode === "venues" ? "hidden" : ""}`}>
          <h2 id="admin-venues-heading" className="text-[22px] font-semibold tracking-[-0.03em]">Venues</h2>
          <button
            type="button"
            onClick={() => openEditor({ kind: "venue", id: null })}
            className="inline-flex h-9 shrink-0 items-center rounded-full bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-3.5 text-[13px] font-semibold text-white"
          >
            + Add Venue
          </button>
        </div>
        {venues && visibleVenues.length === 0 ? (
          <p className="px-4 pt-3 text-sm text-white/55">{query.trim() ? "No venues match that search." : "No venues yet."}</p>
        ) : null}
        {visibleVenues.length > 0 ? (
          <div
            ref={venueScrollerRef}
            className={mode === "venues" ? "mt-3 flex flex-col gap-3 px-4" : "wm-venue-row"}
            role="list"
            aria-labelledby="admin-venues-heading"
            onScroll={(event) => {
              if (!returning.current) placeRef.current.x = event.currentTarget.scrollLeft;
            }}
          >
            {visibleVenues.map((venue) => {
              const id = str(venue.id);
              const name = str(venue.name) || "Untitled venue";
              const category = venueCategory(venue);
              const kind = VENUE_PLACE_CATEGORY_LABEL[category];
              const price = venuePriceText(category);
              const place = str(venue.neighborhood) || str(venue.area) || str(venue.city) || "Miami";
              const allowance = venueGuests(category) === "1" ? "1 guest" : `up to ${venueGuests(category)} guests`;
              const status = venueStatus(venue);
              return (
                <div key={id} role="listitem" className="min-w-0" data-listing-kind="venue" data-listing-id={id}>
                  <ListingCard
                    name={name}
                    line={`${kind} · ${place}`}
                    detail={[price, allowance].filter(Boolean).join(" · ")}
                    photo={venuePhoto(venue)}
                    tone={toneFor(category)}
                    status={status}
                    deleteLabel="Archive"
                    photoClass={mode === "venues" ? "h-[168px]" : "h-[128px]"}
                    onEdit={() => openEditor({ kind: "venue", id })}
                    onDelete={() => {
                      const linked = (events ?? []).filter((event) => str(event.venue_id) === id && !hiddenEvent(event)).length;
                      setPendingDelete({ kind: "venue", id, name, linked });
                    }}
                    footer={
                      status === "Published" ? (
                        <a href={`/venues/${id}`} className="inline-flex h-11 items-center text-[13px] font-semibold text-[#8FD0FF]">
                          Customer preview
                        </a>
                      ) : null
                    }
                  />
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className={`mt-6 ${mode === "venues" ? "hidden" : ""}`} aria-labelledby="admin-events-heading">
        <div className="flex items-center justify-between gap-3 px-4">
          <h2 id="admin-events-heading" className="text-[22px] font-semibold tracking-[-0.03em]">Events</h2>
          <button
            type="button"
            onClick={() => openEditor({ kind: "event", id: null })}
            className="inline-flex h-11 shrink-0 items-center rounded-full bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-3.5 text-[13px] font-semibold text-white"
          >
            + Add Event
          </button>
        </div>
        <div className="mt-3 flex gap-2 overflow-x-auto px-4" role="group" aria-label="Event filters">
          {(
            [
              ["upcoming", "Upcoming"],
              ["drafts", "Drafts"],
              ["past", "Past"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={eventFilter === key}
              onClick={() => setEventFilter(key)}
              className={`h-11 shrink-0 rounded-full px-3.5 text-[13px] font-medium ${eventFilter === key ? "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white" : "border border-white/15 bg-[#0A3E72] text-white/70"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {events && visibleEvents.length === 0 ? (
          <p className="px-4 pt-4 text-sm text-white/55">{query.trim() ? "No events match that search." : "No events yet."}</p>
        ) : null}
        {visibleEvents.length > 0 ? (
          <div className="mt-3 flex flex-col gap-3 px-4" role="list" aria-labelledby="admin-events-heading">
            {visibleEvents.map((event) => {
              const id = str(event.id);
              const name = str(event.name) || "Untitled event";
              const when = miamiCardWhen(event.starts_at, event.local_date, event.local_time_text);
              const price = eventPriceText(event);
              const guests = guestPhrase(event);
              const detail = [price, guests].filter(Boolean).join(" · ");
              const category = str(event.experience_category) || str(event.category);
              const status = phoneEventStatus(event);
              const venueName = str(event.venue_name);
              return (
                <div key={id} role="listitem" className="min-w-0" data-listing-kind="event" data-listing-id={id}>
                  <ListingCard
                    name={name}
                    line={venueName ? `${venueName} · ${when}` : when}
                    detail={detail}
                    photo={eventPhoto(event, venues ?? [])}
                    tone={toneFor(category)}
                    status={status}
                    photoClass="h-[168px]"
                    deleteLabel="Archive"
                    onEdit={() => openEditor({ kind: "event", id })}
                    onDelete={() => setPendingDelete({ kind: "event", id, name, linked: 0 })}
                    footer={
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void duplicateEvent(id, name)}
                          className="inline-flex h-11 items-center rounded-xl bg-[#1C2433] px-3 text-[13px] font-medium disabled:opacity-50"
                        >
                          Duplicate
                        </button>
                        {status === "Published" ? (
                          <a href={`/experience/${id}`} className="inline-flex h-11 items-center rounded-xl bg-[#1C2433] px-3 text-[13px] font-medium">
                            Preview
                          </a>
                        ) : (
                          <span className="inline-flex h-11 items-center text-[12px] text-white/40">Drafts stay private</span>
                        )}
                      </div>
                    }
                  />
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      {editor ? (
        <ListingSheet
          key={`${editor.kind}-${editor.id ?? "new"}`}
          target={editor}
          venues={venues ?? []}
          events={events ?? []}
          busy={busy}
          setBusy={setBusy}
          onClose={() => {
            setEditor(null);
            releasePlace();
          }}
          onSaved={afterSave}
          onError={setError}
        />
      ) : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 lg:items-center" role="dialog" aria-modal="true" aria-labelledby="delete-listing-title">
          <button type="button" className="absolute inset-0" aria-label="Close" onClick={() => (busy ? undefined : setPendingDelete(null))} />
          <div className="relative w-full max-w-[440px] rounded-t-[28px] border border-white/10 bg-[#101622] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 lg:max-w-[480px] lg:rounded-[28px]">
            <h2 id="delete-listing-title" className="text-[22px] font-semibold tracking-[-0.03em]">
              Archive {pendingDelete.name}?
            </h2>
            <p className="mt-2 text-sm leading-6 text-white/70">
              This hides {pendingDelete.name} from Discover and search. New checkout cannot start.
              {pendingDelete.linked > 0
                ? ` ${pendingDelete.linked} linked ${pendingDelete.linked === 1 ? "event" : "events"} at this venue will leave Discover too.`
                : ""}
              {" "}Existing bookings and payments stay on record.
            </p>
            <div className="mt-4 flex gap-3">
              <button type="button" disabled={busy} onClick={() => setPendingDelete(null)} className="h-12 flex-1 rounded-xl border border-white/20 text-[15px] font-semibold">Cancel</button>
              <button type="button" disabled={busy} onClick={() => void confirmDelete()} className="h-12 flex-1 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[15px] font-semibold text-white disabled:opacity-50">
                {busy ? "Saving…" : "Archive"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatusPill({ status }: { status: "Published" | "Draft" | "Archived" }) {
  if (status === "Published") {
    return <span className="inline-flex rounded-md bg-[#12351F] px-2 py-0.5 text-[11px] font-semibold text-[#3DDC84]">Published</span>;
  }
  if (status === "Draft") {
    return <span className="inline-flex rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200">Draft</span>;
  }
  return <span className="inline-flex rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white/50">Archived</span>;
}

function ListingCard({
  name,
  line,
  detail,
  photo,
  tone,
  status,
  photoClass,
  onEdit,
  onDelete,
  deleteLabel = "Delete",
  footer,
}: {
  name: string;
  line: string;
  detail?: string;
  photo: string;
  tone: PhotoTone;
  status: "Published" | "Draft" | "Archived";
  photoClass: string;
  onEdit: () => void;
  onDelete: () => void;
  deleteLabel?: string;
  footer?: ReactNode;
}) {
  return (
    <article className="min-w-0 rounded-2xl border border-white/10 bg-[#0B4C86]/75 p-2.5">
      <div className={`relative overflow-hidden rounded-xl border border-white/10 ${photoClass}`}>
        <PhotoFallback src={photo || null} alt={photo ? name : ""} label={name} tone={tone} hideLabel eager />
      </div>
      <div className="mt-2.5 flex items-start justify-between gap-2 px-0.5 pb-0.5">
        <div className="min-w-0">
          <h3 className="truncate text-[16px] font-semibold leading-tight">{name}</h3>
          {line ? <p className="mt-1 truncate text-[13px] text-white/55">{line}</p> : null}
          {detail ? <p className="mt-0.5 truncate text-[13px] text-white/80">{detail}</p> : null}
          <div className="mt-2">
            <StatusPill status={status} />
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={onEdit} aria-label={`Edit ${name}`} className="inline-flex h-11 items-center gap-1 rounded-xl bg-[#1C2433] px-2.5 text-[12px] font-medium text-white">
            <Pencil size={14} aria-hidden />
            Edit
          </button>
          <button type="button" onClick={onDelete} aria-label={`${deleteLabel} ${name}`} className="inline-flex h-11 items-center gap-1 rounded-xl bg-[#1C2433] px-2.5 text-[12px] font-medium text-white">
            <Trash2 size={14} aria-hidden />
            {deleteLabel}
          </button>
        </div>
      </div>
      {footer ? <div className="mt-2 px-0.5">{footer}</div> : null}
    </article>
  );
}

function ListingSheet({
  target,
  venues,
  events,
  busy,
  setBusy,
  onClose,
  onSaved,
  onError,
}: {
  target: EditorTarget;
  venues: Row[];
  events: Row[];
  busy: boolean;
  setBusy: (value: boolean) => void;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  useKeyboardInset();
  const venue = target.kind === "venue" ? venues.find((item) => str(item.id) === target.id) ?? null : null;
  const event = target.kind === "event" ? events.find((item) => str(item.id) === target.id) ?? null : null;
  const adding = target.id == null;
  const [offset, setOffset] = useState(0);
  const drag = useRef<number | null>(null);
  const allowClose = useRef<() => boolean>(() => true);

  function requestClose() {
    if (busy) return;
    if (!allowClose.current()) return;
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 lg:items-center" role="dialog" aria-modal="true" aria-labelledby="listing-editor-title">
      <button type="button" className="absolute inset-0" aria-label="Close editor" onClick={requestClose} />
      <div
        className="relative flex max-h-[min(92dvh,860px)] w-full max-w-[440px] flex-col rounded-t-[28px] border border-white/10 bg-[#101622] lg:max-h-[min(860px,90dvh)] lg:max-w-[480px] lg:rounded-[28px]"
        style={{ marginBottom: "var(--wm-keyboard, 0px)", transform: offset ? `translateY(${offset}px)` : undefined }}
        data-editor={target.kind}
      >
        <div
          className="flex justify-center pt-2.5"
          onPointerDown={(event) => {
            drag.current = event.clientY;
          }}
          onPointerMove={(event) => {
            if (drag.current == null) return;
            setOffset(Math.max(0, event.clientY - drag.current));
          }}
          onPointerUp={() => {
            if (offset > 90) requestClose();
            setOffset(0);
            drag.current = null;
          }}
          onPointerCancel={() => {
            setOffset(0);
            drag.current = null;
          }}
        >
          <span className="h-1 w-10 rounded-full bg-white/25" aria-hidden />
        </div>
        {target.kind === "venue" ? (
          <VenueEditor
            venue={venue}
            adding={adding}
            knownIds={venues.map((item) => str(item.id))}
            busy={busy}
            setBusy={setBusy}
            onClose={requestClose}
            onArmClose={(guard) => {
              allowClose.current = guard;
            }}
            onSaved={onSaved}
            onError={onError}
          />
        ) : (
          <EventEditor
            event={event}
            venues={venues}
            adding={adding}
            busy={busy}
            setBusy={setBusy}
            onClose={requestClose}
            onArmClose={(guard) => {
              allowClose.current = guard;
            }}
            onSaved={onSaved}
            onError={onError}
          />
        )}
      </div>
    </div>
  );
}

function SheetFrame({
  title,
  adding,
  busy,
  busyLabel,
  error,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  adding: boolean;
  busy: boolean;
  busyLabel: string;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  function requestClose() {
    if (busy) return;
    onClose();
  }

  return (
    <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-2">
        <h2 id="listing-editor-title" className="text-[22px] font-semibold tracking-[-0.03em]">{title}</h2>
        <button type="button" onClick={requestClose} disabled={busy} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-white/70">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4">{children}</div>
      {error ? <p className="px-4 pb-2 text-sm text-rose-200" role="alert">{error}</p> : null}
      <div className="shrink-0 border-t border-white/10 bg-[#101622] px-4 pt-3" style={{ paddingBottom: "max(0.85rem, env(safe-area-inset-bottom))" }}>
        {adding ? (
          <div className="flex gap-2">
            <button type="submit" name="intent" value="draft" disabled={busy} className="h-12 flex-1 rounded-xl border border-white/20 text-[15px] font-semibold disabled:opacity-50">
              {busy ? busyLabel : error ? "Retry draft" : "Save draft"}
            </button>
            <button type="submit" name="intent" value="publish" disabled={busy} className="h-12 flex-[1.3] rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[15px] font-semibold text-white disabled:opacity-50">
              {busy ? busyLabel : error ? "Retry" : "Publish"}
            </button>
          </div>
        ) : (
          <>
            <button type="submit" name="intent" value="save" disabled={busy} className="h-12 w-full rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[16px] font-semibold text-white disabled:opacity-50">
              {busy ? busyLabel : error ? "Retry" : "Save changes"}
            </button>
            <p className="mt-2 text-center text-[12px] text-white/45">Published changes appear in the app</p>
          </>
        )}
      </div>
    </form>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="block text-[13px] text-white/55" htmlFor={id}>{label}</label>
      <div className="mt-1.5">{children}</div>
      {error ? <p className="mt-1 text-[12px] leading-4 text-[#ffb4b4]" role="alert">{error}</p> : null}
    </div>
  );
}

function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-[15px] font-medium">Published</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Published"
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative h-7 w-12 rounded-full transition ${on ? "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0]" : "bg-white/20"}`}
      >
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition ${on ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

function PhotoField({
  id,
  alt,
  src,
  preview,
  progress,
  onFile,
}: {
  id: string;
  alt: string;
  src: string;
  preview: string;
  progress: number | null;
  onFile: (file: File | null) => void;
}) {
  return (
    <div>
      <div className="relative h-[168px] overflow-hidden rounded-xl border border-white/10 bg-[#141018]">
        {preview ? (
          // Local preview of the file just chosen.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <PhotoFallback src={src || null} alt={alt} label={alt} tone="nightlife" hideLabel eager />
        )}
        <label htmlFor={id} className="absolute bottom-3 right-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-[13px] font-medium text-white">
          <Camera size={14} aria-hidden />
          Change photo
        </label>
      </div>
      <input id={id} type="file" accept={PHOTO_ACCEPT} className="sr-only" onChange={(event) => onFile(event.target.files?.[0] ?? null)} />
      {progress != null ? <p className="mt-1 text-[12px] text-white/60">Uploading photo… {progress}%</p> : null}
      {progress == null && !preview ? <p className="mt-1 text-[12px] text-white/45">JPEG, PNG, WebP, or iPhone HEIC. The previous photo stays until the new one is saved.</p> : null}
    </div>
  );
}

function VenueEditor({
  venue,
  adding,
  knownIds,
  busy,
  setBusy,
  onClose,
  onArmClose,
  onSaved,
  onError,
}: {
  venue: Row | null;
  adding: boolean;
  knownIds: string[];
  busy: boolean;
  setBusy: (value: boolean) => void;
  onClose: () => void;
  onArmClose: (guard: () => boolean) => void;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const initialCategory = venue ? venueCategory(venue) : "nightclub";
  const [name, setName] = useState(venue ? str(venue.name) : "");
  const [category, setCategory] = useState<VenuePlaceCategory>(initialCategory);
  const [address, setAddress] = useState(venue ? str(venue.address) : "");
  const [hours, setHours] = useState(venue ? str(venue.hours_text) : "");
  const [dollars, setDollars] = useState(venueDollars(initialCategory));
  const [guests, setGuests] = useState(venueGuests(initialCategory));
  const [published, setPublished] = useState(venue ? venue.directory_active !== false && !venue.archived_at : false);
  const [neighborhood, setNeighborhood] = useState(venue ? str(venue.neighborhood) || str(venue.area) : "Miami");
  const [website, setWebsite] = useState(venue ? str(venue.official_url) : "");
  const [instagram, setInstagram] = useState(venue ? str(venue.instagram) : "");
  const [phone, setPhone] = useState(venue ? str(venue.phone) : "");
  const [contactName, setContactName] = useState(venue ? str(venue.contact_name) : "");
  const [businessEmail, setBusinessEmail] = useState(venue ? str(venue.business_email) : "");
  const [description, setDescription] = useState(venue ? str(venue.description) : "");
  const [photoUrl, setPhotoUrl] = useState(venue ? venuePhoto(venue) : "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [extraFile, setExtraFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldError, setFieldError] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<number | null>(null);
  const createdId = useRef(venue ? str(venue.id) : "");
  const lock = useRef(false);
  const baseline = useRef("");

  const snapshot = JSON.stringify({ name, category, address, hours, dollars, guests, published, neighborhood, website, instagram, phone, contactName, businessEmail, description, photo: photoFile?.name ?? "", extra: extraFile?.name ?? "" });
  if (!baseline.current) baseline.current = snapshot;
  onArmClose(() => snapshot === baseline.current || window.confirm("Discard unsaved changes?"));

  useEffect(() => {
    if (!photoFile) return;
    const url = URL.createObjectURL(photoFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  async function onSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (lock.current) return;
    const intent = adding ? submitIntent(formEvent) : published ? "publish" : "draft";
    const nextErrors: Record<string, string> = {};
    const trimmed = name.trim();
    if (trimmed.length < 2) nextErrors.name = "Enter a venue name.";
    if ((adding || address.trim()) && address.trim().length < 4) nextErrors.address = "Enter the street address.";
    if (website.trim() && !/^https?:\/\//i.test(website.trim())) nextErrors.website = "Website must start with http:// or https://.";
    const expected = venueDollars(category);
    if (dollars.trim() && dollars.trim() !== expected) {
      nextErrors.price = expected
        ? `This category uses ${venuePriceText(category)} total. Custom prices belong on an event.`
        : "This category does not have a standard price. Set the price on an event.";
    }
    const allowance = venueGuests(category);
    if (guests !== allowance && guests !== "1" && guests !== "2") nextErrors.guests = "Guest allowance is 1 or 2.";
    if ((category === "nightclub" || category === "lounge" || category === "yacht") && guests !== "1") {
      nextErrors.guests = "Nightclub and yacht bookings are exactly 1 guest.";
    }
    const chosen = chosenPhoto("venue-photo", photoFile);
    if (chosen) {
      const invalid = photoFileError(chosen);
      if (invalid) nextErrors.photo = invalid;
    }
    if (extraFile) {
      const invalid = photoFileError(extraFile);
      if (invalid) nextErrors.extra = invalid;
    }
    setFieldError(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.website || nextErrors.extra) setMoreOpen(true);
      setFormError("");
      return;
    }
    lock.current = true;
    setBusy(true);
    setFormError("");
    onError("");
    try {
      const response = await fetch("/api/operator/directory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: createdId.current || undefined,
          name: trimmed,
          neighborhood: neighborhood.trim().length >= 2 ? neighborhood.trim() : address.trim().slice(0, 80) || "Miami",
          address: address.trim(),
          hoursText: hours.trim(),
          placeCategories: [category],
          officialUrl: website.trim(),
          instagram: instagram.trim(),
          phone: phone.trim(),
          contactName: contactName.trim(),
          businessEmail: businessEmail.trim(),
          description: description.trim(),
          active: intent === "publish",
          city: "Miami",
          ...(createdId.current ? {} : { priority: true }),
        }),
      });
      const payload = await readJson(response);
      if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not save this venue.");
      const id = str(payload.id);
      if (!id) throw new Error("The venue saved, but its id did not come back.");
      if (!createdId.current && knownIds.includes(id)) throw new Error(`${trimmed} is already in the list. Use the pencil on that card.`);
      createdId.current = id;
      if (chosen) {
        setProgress(0);
        const body = new FormData();
        body.set("id", id);
        body.set("kind", "hero");
        body.set("photo", chosen);
        body.set("uploadSeq", nextUploadSeq());
        const uploaded = await postForm("/api/operator/directory", body, setProgress, `venue:${id}`);
        if (!uploaded.superseded && str(uploaded.photoUrl)) setPhotoUrl(str(uploaded.photoUrl));
        else if (uploaded.superseded && str(uploaded.photoUrl)) setPhotoUrl(str(uploaded.photoUrl));
        setPhotoFile(null);
        setProgress(null);
      }
      if (extraFile) {
        setProgress(0);
        const body = new FormData();
        body.set("id", id);
        body.set("kind", "gallery");
        body.set("photo", extraFile);
        body.set("uploadSeq", nextUploadSeq());
        await postForm("/api/operator/directory", body, setProgress, `venue-extra:${id}`);
        setExtraFile(null);
        setProgress(null);
      }
      await onSaved();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not save this venue.";
      if (message !== "aborted") {
        setFormError(message === "aborted" ? "" : `${message} Your other edits are still here. Tap Retry.`);
        onError(message);
      }
      setProgress(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <SheetFrame
      title={adding ? "Add venue" : "Edit venue"}
      adding={adding}
      busy={busy}
      busyLabel={progress != null ? `Uploading ${progress}%` : "Saving…"}
      error={formError}
      onClose={onClose}
      onSubmit={(formEvent) => void onSubmit(formEvent)}
    >
      <PhotoField id="venue-photo" alt={name || "Venue photo"} src={photoUrl} preview={preview} progress={progress} onFile={setPhotoFile} />
      {fieldError.photo ? <p className="text-[12px] text-[#ffb4b4]">{fieldError.photo}</p> : null}
      <Field id="venue-name" label="Venue name" error={fieldError.name}>
        <input id="venue-name" value={name} onChange={(event) => setName(event.target.value)} className={inputClass} autoComplete="off" />
      </Field>
      <Field id="venue-category" label="Category">
        <select
          id="venue-category"
          value={category}
          onChange={(event) => {
            const next = event.target.value as VenuePlaceCategory;
            setCategory(next);
            setDollars(venueDollars(next));
            setGuests(venueGuests(next));
          }}
          className={inputClass}
        >
          {VENUE_PLACE_CATEGORIES.map((item) => (
            <option key={item} value={item}>{VENUE_PLACE_CATEGORY_LABEL[item]}</option>
          ))}
        </select>
      </Field>
      <Field id="venue-address" label="Address" error={fieldError.address}>
        <input id="venue-address" value={address} onChange={(event) => setAddress(event.target.value)} className={inputClass} autoComplete="street-address" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="venue-price" label="Price" error={fieldError.price}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/70">$</span>
            <input id="venue-price" inputMode="decimal" value={dollars} onChange={(event) => setDollars(event.target.value.replace(/[^0-9.]/g, ""))} className={`${inputClass} pl-7`} />
          </div>
        </Field>
        <Field id="venue-guests" label="Guests" error={fieldError.guests}>
          <input id="venue-guests" inputMode="numeric" value={guests} onChange={(event) => setGuests(event.target.value.replace(/\D/g, "").slice(0, 1))} className={inputClass} />
        </Field>
      </div>
      <Field id="venue-hours" label="Opening hours">
        <input id="venue-hours" value={hours} onChange={(event) => setHours(event.target.value)} placeholder="Fri 10 PM–4 AM" className={inputClass} />
      </Field>
      <Toggle on={published} onChange={setPublished} disabled={busy} />
      <div className="border-t border-white/10 pt-1">
        <button type="button" onClick={() => setMoreOpen((open) => !open)} className="flex h-12 w-full items-center justify-between text-[15px] font-medium" aria-expanded={moreOpen}>
          More options
          <ChevronDown className={`h-5 w-5 text-white/60 transition ${moreOpen ? "rotate-180" : ""}`} />
        </button>
        {moreOpen ? (
          <div className="space-y-3 pb-2">
            <Field id="venue-neighborhood" label="Neighborhood">
              <input id="venue-neighborhood" value={neighborhood} onChange={(event) => setNeighborhood(event.target.value)} className={inputClass} />
            </Field>
            <Field id="venue-website" label="Website" error={fieldError.website}>
              <input id="venue-website" value={website} onChange={(event) => setWebsite(event.target.value)} className={inputClass} inputMode="url" />
            </Field>
            <Field id="venue-instagram" label="Instagram">
              <input id="venue-instagram" value={instagram} onChange={(event) => setInstagram(event.target.value)} className={inputClass} />
            </Field>
            <Field id="venue-phone" label="Phone">
              <input id="venue-phone" value={phone} onChange={(event) => setPhone(event.target.value)} className={inputClass} inputMode="tel" />
            </Field>
            <Field id="venue-contact" label="Contact name">
              <input id="venue-contact" value={contactName} onChange={(event) => setContactName(event.target.value)} className={inputClass} />
            </Field>
            <Field id="venue-email" label="Email">
              <input id="venue-email" value={businessEmail} onChange={(event) => setBusinessEmail(event.target.value)} className={inputClass} inputMode="email" />
            </Field>
            <Field id="venue-description" label="Description">
              <textarea id="venue-description" value={description} onChange={(event) => setDescription(event.target.value)} rows={3} className={`${inputClass} h-auto py-2`} />
            </Field>
            <Field id="venue-extra" label="Additional photo" error={fieldError.extra}>
              <input id="venue-extra" type="file" accept={PHOTO_ACCEPT} className={`${inputClass} py-2`} onChange={(event) => setExtraFile(event.target.files?.[0] ?? null)} />
            </Field>
          </div>
        ) : null}
      </div>
    </SheetFrame>
  );
}

function EventEditor({
  event,
  venues,
  adding,
  busy,
  setBusy,
  onClose,
  onArmClose,
  onSaved,
  onError,
}: {
  event: Row | null;
  venues: Row[];
  adding: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onClose: () => void;
  onArmClose: (guard: () => boolean) => void;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const originalVenue = event ? str(event.venue_id) : "";
  const originalDate = event ? listingMiamiDate(event.starts_at, event.local_date) : "";
  const originalTime = event ? isoToEasternTime(event.starts_at ? str(event.starts_at) : null) || "" : "";
  const initialCategory = event ? str(event.experience_category) || "nightclub" : "nightclub";
  const [name, setName] = useState(event ? str(event.name) : "");
  const [venueId, setVenueId] = useState(originalVenue);
  const [localDate, setLocalDate] = useState(originalDate || (adding ? upcomingFriday() : ""));
  const [startTime, setStartTime] = useState(originalTime || "23:00");
  const [dollars, setDollars] = useState(event ? eventDollars(event) : "500");
  const [experienceCategory, setExperienceCategory] = useState(initialCategory);
  const [description, setDescription] = useState(event ? str(event.description) : "");
  const [includedCopy, setIncludedCopy] = useState(event ? str(event.included_copy) : "");
  const [extrasCopy, setExtrasCopy] = useState(event ? str(event.extras_copy) : "");
  const [capacity, setCapacity] = useState(event ? str(event.capacity) : "");
  const [officialSource, setOfficialSource] = useState(event ? str(event.official_source_url) : "");
  const [endTime, setEndTime] = useState(event ? isoToEasternTime(event.ends_at ? str(event.ends_at) : null) : "");
  const [ageRequirement, setAgeRequirement] = useState(event ? str(event.age_requirement) || "21+" : "21+");
  const [dressCode, setDressCode] = useState(event ? str(event.dress_code) : "");
  const [musicGenre, setMusicGenre] = useState(event ? str(event.music_genre) : "");
  const [maxGuests, setMaxGuests] = useState(
    event && event.max_guests != null ? str(event.max_guests) : fixedPartySize(initialCategory) === 1 ? "1" : "2",
  );
  const [published, setPublished] = useState(eventIsLive(event));
  const [bookingsOpen, setBookingsOpen] = useState(event ? !str(event.booking_status_note).startsWith("BOOKINGS_PAUSED") : true);
  const [photoUrl, setPhotoUrl] = useState(event ? photoSrc(event.image_url) : "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldError, setFieldError] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<number | null>(null);
  const createdId = useRef(event ? str(event.id) : "");
  const lock = useRef(false);
  const baseline = useRef("");
  const guestLocked = fixedPartySize(experienceCategory) === 1;
  const slots = Array.isArray((event?.availability as { slots?: unknown[] } | undefined)?.slots)
    ? ((event?.availability as { slots: Array<{ date?: string; time?: string }> }).slots ?? [])
    : [];

  const snapshot = JSON.stringify({
    name, venueId, localDate, startTime, dollars, experienceCategory, description, includedCopy, extrasCopy,
    capacity, officialSource, endTime, ageRequirement, dressCode, musicGenre, maxGuests, published, bookingsOpen,
    photo: photoFile?.name ?? "",
  });
  if (!baseline.current) baseline.current = snapshot;
  onArmClose(() => snapshot === baseline.current || window.confirm("Discard unsaved changes?"));

  useEffect(() => {
    if (!photoFile) return;
    const url = URL.createObjectURL(photoFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  function applyCategory(next: string) {
    setExperienceCategory(next);
    if (fixedPartySize(next) === 1) setMaxGuests("1");
    const rate = categoryRate(next);
    if (adding && rate) setDollars(String(rate.cents / 100));
  }

  async function onSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (lock.current) return;
    const intent = adding ? submitIntent(formEvent) : published ? "publish" : "draft";
    const nextErrors: Record<string, string> = {};
    const trimmed = name.trim();
    if (trimmed.length < 2) nextErrors.name = "Enter an event name.";
    if (!venueId) nextErrors.venue = "Choose a venue.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) nextErrors.date = "Choose a Miami date.";
    if (!/^\d{2}:\d{2}$/.test(startTime)) nextErrors.time = "Choose a Miami time.";
    const cents = dollars.trim() === "" ? null : customTotalCents(dollars);
    if (intent === "publish" && cents == null) nextErrors.price = "Enter a price in dollars, like 500.";
    if (dollars.trim() !== "" && cents == null) nextErrors.price = "Enter a price in dollars, like 500.";
    const forced = fixedPartySize(experienceCategory);
    const guestLimit = forced === 1 ? 1 : maxGuests.trim() === "" ? null : Number(maxGuests);
    if (guestLimit != null && guestLimit !== 1 && guestLimit !== 2) nextErrors.guests = "Guests must be 1 or 2.";
    if (experienceCategory === "dinner" && guestLimit != null && guestLimit > 2) nextErrors.guests = "Dinner allows up to 2 guests.";
    const chosen = chosenPhoto("event-photo", photoFile);
    if (chosen) {
      const invalid = photoFileError(chosen);
      if (invalid) nextErrors.photo = invalid;
    }
    if (officialSource.trim() && !/^https?:\/\//i.test(officialSource.trim())) nextErrors.source = "Official source must start with http:// or https://.";
    setFieldError(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.source) setMoreOpen(true);
      setFormError("");
      return;
    }
    const venue = venues.find((item) => str(item.id) === venueId);
    const source = officialSource.trim() || str(venue?.official_url) || "https://wingman-app.com";
    lock.current = true;
    setBusy(true);
    setFormError("");
    onError("");
    try {
      let id = createdId.current;
      if (!id) {
        const response = await fetch("/api/operator/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_event",
            name: trimmed,
            venueName: str(venue?.name),
            localDate,
            localTimeText: startTime,
            officialSourceUrl: source,
            category: experienceCategory === "dinner" ? "Dining" : experienceCategory === "yacht" ? "Yacht" : "Nightlife",
            experienceCategory,
            area: str(venue?.area) || str(venue?.neighborhood) || "Miami",
            ageRequirement: ageRequirement.trim() || "21+",
            ...(cents ? { experiencePriceCents: cents, priceType: "per_booking" } : {}),
            ...(guestLimit ? { maxGuests: guestLimit } : {}),
            capacity: capacity.trim() || undefined,
            description: description.trim() || undefined,
            includedCopy: includedCopy.trim() || undefined,
            extrasCopy: extrasCopy.trim() || undefined,
            dressCode: dressCode.trim() || undefined,
            musicGenre: musicGenre.trim() || undefined,
            publish: false,
          }),
        });
        const payload = await readJson(response);
        if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not add this event.");
        id = str(payload.eventId);
        if (!id) throw new Error("The event was added, but its id did not come back.");
        createdId.current = id;
      } else {
        const body: Record<string, unknown> = {
          action: "update",
          eventId: id,
          name: trimmed,
          experienceCategory,
          description: description.trim() || null,
          includedCopy: includedCopy.trim() || null,
          extrasCopy: extrasCopy.trim() || null,
          ageRequirement: ageRequirement.trim() || undefined,
          dressCode: dressCode.trim() || undefined,
          musicGenre: musicGenre.trim() || undefined,
          capacity: capacity.trim() === "" ? null : Number(capacity),
          maxGuests: guestLimit,
          localDate,
          startTime,
        };
        if (cents) {
          body.experiencePriceCents = cents;
          body.priceType = "per_booking";
        }
        if (venueId !== originalVenue) body.venueId = venueId;
        if (endTime) body.endTime = endTime;
        if (officialSource.trim() && officialSource.trim() !== str(event?.official_source_url)) body.officialSourceUrl = officialSource.trim();
        const response = await fetch("/api/operator/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = await readJson(response);
        if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not save this event.");
      }
      if (chosen && id) {
        setProgress(0);
        const body = new FormData();
        body.set("eventId", id);
        body.set("photo", chosen);
        body.set("uploadSeq", nextUploadSeq());
        const uploaded = await postForm("/api/operator/events", body, setProgress, `event:${id}`);
        if (str(uploaded.photoUrl)) setPhotoUrl(str(uploaded.photoUrl));
        setPhotoFile(null);
        setProgress(null);
      }
      const wasLive = eventIsLive(event) || Boolean(createdId.current && !adding && published);
      if (intent === "publish") {
        const approved = await fetch("/api/operator/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve", eventId: id }),
        });
        const approvedPayload = await readJson(approved);
        if (!approved.ok || approvedPayload.error) throw new Error(str(approvedPayload.error) || "Saved, but Publish did not complete.");
        const publishedResponse = await fetch("/api/operator/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "publish", eventId: id }),
        });
        const publishedPayload = await readJson(publishedResponse);
        if (!publishedResponse.ok || publishedPayload.error) throw new Error(str(publishedPayload.error) || "Saved, but Publish did not complete.");
      } else if (wasLive && !adding) {
        const hidden = await fetch("/api/operator/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "unpublish", eventId: id }),
        });
        const hiddenPayload = await readJson(hidden);
        if (!hidden.ok || hiddenPayload.error) throw new Error(str(hiddenPayload.error) || "Saved, but it is still on Discover.");
      }
      const wasPaused = event ? str(event.booking_status_note).startsWith("BOOKINGS_PAUSED") : false;
      if (bookingsOpen && wasPaused) {
        const resumed = await fetch("/api/operator/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "resume", eventId: id }),
        });
        const resumedPayload = await readJson(resumed);
        if (!resumed.ok || resumedPayload.error) throw new Error(str(resumedPayload.error) || "Saved, but bookings stayed paused.");
      } else if (!bookingsOpen && !wasPaused && !adding) {
        const paused = await fetch("/api/operator/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "pause", eventId: id }),
        });
        const pausedPayload = await readJson(paused);
        if (!paused.ok || pausedPayload.error) throw new Error(str(pausedPayload.error) || "Saved, but new bookings stayed open.");
      }
      await onSaved();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not save this event.";
      if (message !== "aborted") {
        setFormError(`${message} Your other edits are still here. Tap Retry.`);
        onError(message);
      }
      setProgress(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const cover = preview || photoUrl || eventPhoto(event ?? {}, venues);

  return (
    <SheetFrame
      title={adding ? "Add event" : "Edit event"}
      adding={adding}
      busy={busy}
      busyLabel={progress != null ? `Uploading ${progress}%` : "Saving…"}
      error={formError}
      onClose={onClose}
      onSubmit={(formEvent) => void onSubmit(formEvent)}
    >
      <PhotoField id="event-photo" alt={name || "Event photo"} src={cover} preview={preview} progress={progress} onFile={setPhotoFile} />
      {fieldError.photo ? <p className="text-[12px] text-[#ffb4b4]">{fieldError.photo}</p> : null}
      <Field id="event-name" label="Event name" error={fieldError.name}>
        <input id="event-name" value={name} onChange={(change) => setName(change.target.value)} className={inputClass} autoComplete="off" />
      </Field>
      <Field id="event-venue" label="Venue" error={fieldError.venue}>
        <select
          id="event-venue"
          value={venueId}
          onChange={(change) => {
            const next = change.target.value;
            setVenueId(next);
            if (!adding) return;
            const picked = venues.find((item) => str(item.id) === next);
            if (!picked) return;
            applyCategory(experienceForVenue(venueCategory(picked)));
          }}
          className={inputClass}
        >
          <option value="">Choose a venue</option>
          {venueId && !venues.some((item) => str(item.id) === venueId) ? (
            <option value={venueId}>{str(event?.venue_name) || "Current venue"}</option>
          ) : null}
          {venues.filter((item) => !item.archived_at).map((item) => (
            <option key={str(item.id)} value={str(item.id)}>{str(item.name)}</option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="event-date" label="Date" error={fieldError.date}>
          <div className="relative">
            <input id="event-date" type="date" value={localDate} onChange={(change) => setLocalDate(change.target.value)} className={`${inputClass} [color-scheme:dark]`} />
          </div>
        </Field>
        <Field id="event-time" label="Time" error={fieldError.time}>
          <div className="relative">
            <input id="event-time" type="time" value={startTime} onChange={(change) => setStartTime(change.target.value)} className={`${inputClass} [color-scheme:dark]`} />
          </div>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field id="event-price" label="Price" error={fieldError.price}>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/70">$</span>
            <input id="event-price" inputMode="decimal" value={dollars} onChange={(change) => setDollars(change.target.value.replace(/[^0-9.]/g, ""))} className={`${inputClass} pl-7`} />
          </div>
        </Field>
        <Field id="event-guests" label="Guests" error={fieldError.guests}>
          <input
            id="event-guests"
            inputMode="numeric"
            value={guestLocked ? "1" : maxGuests}
            readOnly={guestLocked}
            onChange={(change) => setMaxGuests(change.target.value.replace(/\D/g, "").slice(0, 1))}
            className={inputClass}
          />
        </Field>
      </div>
      {guestLocked ? <p className="-mt-1 text-[12px] text-white/40">Nightclub and yacht are exactly 1 guest.</p> : null}
      {experienceCategory === "dinner" ? <p className="-mt-1 text-[12px] text-white/40">Dinner is up to 2 guests. The price is the total.</p> : null}
      <Toggle on={published} onChange={setPublished} disabled={busy} />
      <div className="border-t border-white/10 pt-1">
        <button type="button" onClick={() => setMoreOpen((open) => !open)} className="flex h-12 w-full items-center justify-between text-[15px] font-medium" aria-expanded={moreOpen}>
          More options
          <ChevronDown className={`h-5 w-5 text-white/60 transition ${moreOpen ? "rotate-180" : ""}`} />
        </button>
        {moreOpen ? (
          <div className="space-y-3 pb-2">
            <Field id="event-category" label="Category">
              <select id="event-category" value={experienceCategory} onChange={(change) => applyCategory(change.target.value)} className={inputClass}>
                <option value="nightclub">Nightclub</option>
                <option value="dinner">Dinner</option>
                <option value="yacht">Yacht</option>
                <option value="pool_party">Pool party</option>
              </select>
            </Field>
            <Field id="event-end" label="End time">
              <input id="event-end" type="time" value={endTime} onChange={(change) => setEndTime(change.target.value)} className={`${inputClass} [color-scheme:dark]`} />
            </Field>
            <Field id="event-description" label="Description">
              <textarea id="event-description" value={description} onChange={(change) => setDescription(change.target.value)} rows={3} className={`${inputClass} h-auto py-2`} />
            </Field>
            <Field id="event-included" label="What is included">
              <textarea id="event-included" value={includedCopy} onChange={(change) => setIncludedCopy(change.target.value)} rows={3} className={`${inputClass} h-auto py-2`} />
            </Field>
            <Field id="event-extras" label="Booking instructions">
              <textarea id="event-extras" value={extrasCopy} onChange={(change) => setExtrasCopy(change.target.value)} rows={3} className={`${inputClass} h-auto py-2`} />
            </Field>
            <Field id="event-capacity" label="Capacity">
              <input id="event-capacity" inputMode="numeric" value={capacity} onChange={(change) => setCapacity(change.target.value)} className={inputClass} />
            </Field>
            <Field id="event-source" label="Official source" error={fieldError.source}>
              <input id="event-source" value={officialSource} onChange={(change) => setOfficialSource(change.target.value)} placeholder="https://" className={inputClass} inputMode="url" />
            </Field>
            <Field id="event-age" label="Age">
              <input id="event-age" value={ageRequirement} onChange={(change) => setAgeRequirement(change.target.value)} className={inputClass} />
            </Field>
            <Field id="event-dress" label="Dress code">
              <input id="event-dress" value={dressCode} onChange={(change) => setDressCode(change.target.value)} className={inputClass} />
            </Field>
            <Field id="event-music" label="Music">
              <input id="event-music" value={musicGenre} onChange={(change) => setMusicGenre(change.target.value)} className={inputClass} />
            </Field>
            <label className="flex min-h-11 items-center gap-2 text-[14px]">
              <input type="checkbox" checked={bookingsOpen} onChange={(change) => setBookingsOpen(change.target.checked)} className="h-5 w-5 accent-[#1A56F0]" />
              Accepting new bookings
            </label>
            {slots.length > 0 ? (
              <div>
                <p className="text-[13px] text-white/55">Saved time slots</p>
                <ul className="mt-1 space-y-1 text-[13px] text-white/75">
                  {slots.map((slot, index) => (
                    <li key={`${slot.date ?? ""}-${slot.time ?? ""}-${index}`}>{slot.date} · {slot.time}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {event ? (
              <a href={`/admin/events/${str(event.id)}?step=times`} className="inline-flex h-11 items-center text-[14px] font-semibold text-[#8FD0FF]">
                Edit extra dates and times
              </a>
            ) : (
              <p className="text-[12px] text-white/40">Save this event, then extra dates and times can be added.</p>
            )}
          </div>
        ) : null}
      </div>
    </SheetFrame>
  );
}
