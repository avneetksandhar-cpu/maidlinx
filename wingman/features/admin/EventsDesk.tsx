"use client";

import { AvailabilityPanel } from "@/features/admin/AvailabilityPanel";
import { EventDeskTools } from "@/features/admin/EventDeskTools";
import { fixedPartySize } from "@/lib/catalog/party-size";
import { categoryRate, customTotalCents, listingPriceMode } from "@/lib/catalog/pricing";
import { readSchedule, schedulePriceLine, type EventSchedule } from "@/lib/events/availability";
import {
  deskStatus,
  draftMissingPhoto,
  eventIsTonight,
  isImportQueueEvent,
  paymentModeLabel,
  type PaymentMode,
} from "@/lib/events/phone-desk";
import { Camera, MapPin } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type EventRow = Record<string, unknown>;
type Venue = { id: string; name: string };
type Tab = "details" | "datetime" | "pricing" | "media" | "visibility";
type Lane = "all" | "active" | "draft" | "archived";

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

function cardAlerts(event: EventRow): Array<{ paymentId: string; guests: number; mode: PaymentMode }> {
  const raw = event.booking_alerts;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const alerts: Array<{ paymentId: string; guests: number; mode: PaymentMode }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const paymentId = str(row.paymentId);
    if (!paymentId || seen.has(paymentId)) continue;
    seen.add(paymentId);
    const mode = row.mode === "test" || row.mode === "live" ? row.mode : "unknown";
    alerts.push({ paymentId, guests: Number(row.guests) || 0, mode });
  }
  return alerts;
}

function laneOf(event: EventRow): Exclude<Lane, "all"> {
  if (event.hidden_at || event.archived === true) return "archived";
  const status = str(event.discovery_status);
  if (status === "cancelled" || status === "expired") return "archived";
  if (status === "discovery_ready" || status === "bookable") return "active";
  return "draft";
}

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "details", label: "Details" },
  { id: "datetime", label: "Date & Time" },
  { id: "pricing", label: "Pricing & Capacity" },
  { id: "media", label: "Media" },
  { id: "visibility", label: "Visibility" },
];

const inputClass =
  "h-10 w-full rounded-xl border border-white/10 bg-[#090f1c] px-3 text-[13px] text-white outline-none focus:border-[#2563eb]/60";

export function EventsDesk({ eventId, initialDate }: { eventId?: string; initialDate?: string }) {
  const router = useRouter();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [demand, setDemand] = useState<Record<string, Record<string, number>>>({});
  const [guestCounts, setGuestCounts] = useState<Record<string, Record<string, number>>>({});
  const [lane, setLane] = useState<Lane>("all");
  const [focus, setFocus] = useState<"none" | "tonight" | "imports">("none");
  const [tab, setTab] = useState<Tab>("datetime");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    const [eventsResponse, directoryResponse] = await Promise.all([
      fetch("/api/operator/events?demand=1"),
      fetch("/api/operator/directory"),
    ]);
    if (!eventsResponse.ok) {
      throw new Error(eventsResponse.status === 401 || eventsResponse.status === 403 ? "Sign in as a Wingman admin." : "Events could not load.");
    }
    const payload = (await eventsResponse.json()) as {
      events?: EventRow[];
      slotDemand?: Record<string, Record<string, number>>;
      guestCounts?: Record<string, Record<string, number>>;
    };
    const directory = directoryResponse.ok
      ? ((await directoryResponse.json()) as { venues?: Array<Record<string, unknown>> })
      : { venues: [] };
    setEvents(payload.events ?? []);
    setDemand(payload.slotDemand ?? {});
    setGuestCounts(payload.guestCounts ?? {});
    setVenues(
      (directory.venues ?? [])
        .map((venue) => ({ id: str(venue.id), name: str(venue.name) }))
        .filter((venue) => venue.id && venue.name)
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("notice") === "next-week") {
      setNotice("Copied for next week. This draft is unpublished.");
    }
  }, [eventId]);

  useEffect(() => {
    let cancelled = false;
    void load()
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Events could not load.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const importCount = useMemo(
    () => events.filter((event) => laneOf(event) !== "archived" && isImportQueueEvent(event)).length,
    [events],
  );
  const counts = useMemo(() => {
    const tally = { all: events.length, active: 0, draft: 0, archived: 0 };
    for (const event of events) tally[laneOf(event)] += 1;
    return tally;
  }, [events]);
  const visible = events.filter((event) => {
    if (focus === "tonight") return laneOf(event) !== "archived" && eventIsTonight(event);
    if (focus === "imports") return isImportQueueEvent(event);
    return lane === "all" || laneOf(event) === lane;
  });
  const selected = events.find((event) => str(event.id) === eventId) ?? null;

  function replaceEvent(id: string, patch: Partial<EventRow>) {
    setEvents((current) => current.map((event) => (str(event.id) === id ? { ...event, ...patch } : event)));
  }

  return (
    <div className="px-4 py-4 lg:px-6">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "active", "draft", "archived"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => {
              setFocus("none");
              setLane(item);
              if (eventId) router.push("/admin/events");
            }}
            className={`h-9 rounded-full px-3 text-[13px] ${lane === item ? "bg-white/10 text-white" : "text-white/55 hover:bg-white/5"}`}
          >
            {item === "all" ? "All Events" : item[0].toUpperCase() + item.slice(1)} ({counts[item]})
          </button>
        ))}
        <button
          type="button"
          data-desk-filter="tonight"
          aria-pressed={focus === "tonight"}
          onClick={() => {
            setFocus("tonight");
            if (eventId) router.push("/admin/events");
          }}
          className={`h-9 rounded-full px-3 text-[13px] ${focus === "tonight" ? "bg-[#FF2D78] text-white" : "text-white/55 hover:bg-white/5"}`}
        >
          Tonight
        </button>
        <button
          type="button"
          data-desk-filter="imports"
          aria-pressed={focus === "imports"}
          onClick={() => {
            setFocus("imports");
            if (eventId) router.push("/admin/events");
          }}
          className={`h-9 rounded-full px-3 text-[13px] ${focus === "imports" ? "bg-[#FF2D78] text-white" : "text-white/55 hover:bg-white/5"}`}
        >
          Import queue ({importCount})
        </button>
        <Link href="/admin/events/new" className="ml-auto inline-flex h-10 items-center rounded-xl bg-[#2563eb] px-4 text-[14px] font-semibold text-white">
          + Create Event
        </Link>
      </div>
      {error ? <p className="mt-4 text-sm text-rose-200">{error}</p> : null}
      {notice ? <p className="mt-4 text-sm text-emerald-200">{notice}</p> : null}
      {loading ? <p className="mt-6 text-sm text-white/45">Loading events…</p> : null}

      {!loading && !selected ? (
        <ul className="mt-4 divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/10 bg-[#0c1424]">
          {visible.length === 0 ? <li className="px-4 py-6 text-sm text-white/45">No events in this view.</li> : null}
          {visible.map((event) => {
            const status = deskStatus(event);
            const alerts = cardAlerts(event);
            return (
            <li key={str(event.id)} data-event-status={status}>
              <Link href={`/admin/events/${str(event.id)}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03]">
                <EventPhoto event={event} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">{str(event.name)}</span>
                  <span className="block truncate text-[12px] text-white/45">{str(event.venue_name)} · {str(event.local_date).slice(0, 10)}</span>
                  {draftMissingPhoto(event) ? <span className="mt-1 block text-[12px] text-amber-200">Missing photo. You can still publish.</span> : null}
                  {alerts.map((alert) => (
                    <span key={alert.paymentId} className="mt-1 block text-[12px] text-[#ffd0e4]" data-booking-alert={alert.paymentId}>
                      New booking · {alert.guests} {alert.guests === 1 ? "guest" : "guests"} · {paymentModeLabel(alert.mode)}
                    </span>
                  ))}
                </span>
                <span className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] text-white/80">{status}</span>
              </Link>
            </li>
            );
          })}
        </ul>
      ) : null}

      {selected ? (
        <div className="mt-4">
          <article className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#0c1424] p-3">
            <EventPhoto event={selected} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[20px] font-semibold">{str(selected.name)}</h2>
                <span className="rounded-full bg-[#2563eb]/20 px-2 py-0.5 text-[11px] capitalize text-[#9ec1ff]">
                  {str(selected.experience_category) || "Experience"}
                </span>
              </div>
              <p className="mt-1 flex items-center gap-1 text-[12px] text-white/50">
                <MapPin className="h-3.5 w-3.5" aria-hidden />
                {str(selected.venue_name) || "Miami"}
              </p>
            </div>
            <label className="text-[12px] text-white/50">
              <span className="sr-only">Status</span>
              <select
                className="h-9 rounded-full border border-emerald-400/40 bg-emerald-400/10 px-3 text-[12px] text-emerald-200"
                value={laneOf(selected)}
                onChange={(change) => {
                  const next = change.target.value;
                  const action = next === "active" ? "publish" : next === "archived" ? "archive" : "unpublish";
                  setNotice("");
                  setError("");
                  void fetch("/api/operator/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action, eventId: str(selected.id) }),
                  })
                    .then(async (response) => {
                      const payload = (await response.json().catch(() => ({}))) as { error?: string };
                      if (!response.ok || payload.error) throw new Error(payload.error || "Status did not change.");
                      await load();
                      setNotice(next === "active" ? "Event is active." : next === "archived" ? "Event archived." : "Event moved to draft.");
                    })
                    .catch((reason) => setError(reason instanceof Error ? reason.message : "Status did not change."));
                }}
              >
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </article>

          <div className="mt-3 flex gap-1 overflow-x-auto border-b border-white/10">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`h-10 shrink-0 border-b-2 px-3 text-[13px] ${tab === item.id ? "border-[#2563eb] text-white" : "border-transparent text-white/50"}`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="mt-4">
            {tab === "datetime" ? (
              <AvailabilityPanel
                key={str(selected.id)}
                event={selected}
                events={events}
                soldByKey={demand[str(selected.id)] ?? {}}
                guestCounts={guestCounts[str(selected.id)] ?? {}}
                initialDate={initialDate}
                onSaved={(schedule: EventSchedule) => replaceEvent(str(selected.id), { availability: schedule })}
              />
            ) : null}
            <div className="mt-4 max-w-xl">
              <EventDeskTools
                eventId={str(selected.id)}
                missingPhoto={draftMissingPhoto(selected)}
                onDuplicated={(id) => router.push(`/admin/events/${id}?notice=next-week`)}
              />
            </div>
            {tab === "details" ? (
              <DetailsTab event={selected} venues={venues} onSaved={(patch) => replaceEvent(str(selected.id), patch)} />
            ) : null}
            {tab === "pricing" ? <PricingTab event={selected} onSaved={(patch) => replaceEvent(str(selected.id), patch)} /> : null}
            {tab === "media" ? <MediaTab event={selected} onSaved={(photo) => replaceEvent(str(selected.id), { image_url: photo })} /> : null}
            {tab === "visibility" ? (
              <VisibilityTab
                event={selected}
                onChanged={() => {
                  void load();
                }}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EventPhoto({ event }: { event: EventRow }) {
  const photo = str(event.image_url);
  if (photo.startsWith("http")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photo} alt="" className="h-14 w-20 rounded-lg object-cover" />;
  }
  return <span className="flex h-14 w-20 items-center justify-center rounded-lg bg-white/5 text-[10px] text-white/30">No photo</span>;
}

function DetailsTab({ event, venues, onSaved }: { event: EventRow; venues: Venue[]; onSaved: (patch: Partial<EventRow>) => void }) {
  const [name, setName] = useState(str(event.name));
  const [venueId, setVenueId] = useState(str(event.venue_id));
  const [category, setCategory] = useState(str(event.experience_category) || "nightclub");
  const [description, setDescription] = useState(str(event.description));
  const [age, setAge] = useState(str(event.age_requirement) || "21+");
  const [dress, setDress] = useState(str(event.dress_code));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          eventId: str(event.id),
          name,
          experienceCategory: category,
          description,
          ageRequirement: age,
          dressCode: dress,
          ...(venueId && venueId !== str(event.venue_id) ? { venueId } : {}),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok || payload.error) throw new Error(payload.error || "Could not save details.");
      onSaved({
        name,
        venue_id: venueId,
        experience_category: category,
        description,
        age_requirement: age,
        dress_code: dress,
        venue_name: venues.find((venue) => venue.id === venueId)?.name ?? event.venue_name,
      });
      setMessage("Details saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save details.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-xl space-y-3 rounded-2xl border border-white/10 bg-[#0c1424] p-4">
      <label className="block text-[12px] text-white/50">Event name
        <input className={`${inputClass} mt-1`} value={name} onChange={(change) => setName(change.target.value)} />
      </label>
      <label className="block text-[12px] text-white/50">Venue
        <select className={`${inputClass} mt-1`} value={venueId} onChange={(change) => setVenueId(change.target.value)}>
          <option value="">Select a venue</option>
          {venues.map((venue) => (
            <option key={venue.id} value={venue.id}>{venue.name}</option>
          ))}
        </select>
      </label>
      <label className="block text-[12px] text-white/50">Experience
        <select className={`${inputClass} mt-1`} value={category} onChange={(change) => setCategory(change.target.value)}>
          <option value="nightclub">Nightclub — $500 total</option>
          <option value="dinner">Dinner — $450 per booking</option>
          <option value="yacht">Yacht — $400 total</option>
        </select>
      </label>
      <label className="block text-[12px] text-white/50">Description
        <textarea className={`${inputClass} mt-1 h-24 py-2`} value={description} onChange={(change) => setDescription(change.target.value)} />
      </label>
      <label className="block text-[12px] text-white/50">Age
        <input className={`${inputClass} mt-1`} value={age} onChange={(change) => setAge(change.target.value)} />
      </label>
      <label className="block text-[12px] text-white/50">Dress code
        <input className={`${inputClass} mt-1`} value={dress} onChange={(change) => setDress(change.target.value)} />
      </label>
      {error ? <p className="text-[12px] text-rose-200">{error}</p> : null}
      {message ? <p className="text-[12px] text-emerald-200">{message}</p> : null}
      <button type="button" disabled={busy} onClick={() => void save()} className="h-10 rounded-xl bg-[#2563eb] px-4 text-[13px] font-semibold disabled:opacity-50">
        {busy ? "Saving…" : "Save details"}
      </button>
    </div>
  );
}

function PricingTab({ event, onSaved }: { event: EventRow; onSaved: (patch: Partial<EventRow>) => void }) {
  const category = str(event.experience_category) || "dinner";
  const storedCents = event.experience_price_cents == null ? null : Number(event.experience_price_cents);
  const initialMode = listingPriceMode({
    slug: category,
    experiencePriceCents: storedCents,
    priceType: event.price_type,
  });
  const [mode, setMode] = useState<"category" | "custom">(initialMode);
  const [dollars, setDollars] = useState(initialMode === "custom" && storedCents != null ? String(storedCents / 100) : "");
  const [maxGuests, setMaxGuests] = useState(str(event.max_guests) || "2");
  const [capacity, setCapacity] = useState(str(event.capacity));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rate = categoryRate(category);

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const customCents = mode === "custom" ? customTotalCents(dollars) : null;
      if (mode === "custom" && customCents == null) throw new Error("Enter the custom total in dollars.");
      const experiencePriceCents = mode === "custom" ? customCents : null;
      const priceType = mode === "custom" ? "per_booking" : null;
      const leavingCategoryUntouched = mode === "category" && initialMode === "category";
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          eventId: str(event.id),
          ...(leavingCategoryUntouched
            ? {}
            : { experiencePriceCents, priceType }),
          maxGuests: Number(maxGuests),
          capacity: capacity.trim() === "" ? null : Number(capacity),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok || payload.error) throw new Error(payload.error || "Could not save pricing.");
      onSaved({
        ...(leavingCategoryUntouched
          ? {}
          : { experience_price_cents: experiencePriceCents, price_type: priceType }),
        max_guests: Number(maxGuests),
        capacity: capacity.trim() === "" ? null : Number(capacity),
      });
      setMessage(
        mode === "custom"
          ? "Custom price saved as the total for one booking."
          : "This event uses the category price. Dinner stays $450 total for 1 or 2 guests.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save pricing.");
    } finally {
      setBusy(false);
    }
  }

  const categoryCopy = rate
    ? schedulePriceLine({ cents: rate.cents, perPerson: rate.perPerson, maxGuests: Number(maxGuests) || 2, partySize: fixedPartySize(category) })
    : "Standard price";
  const ownCents = mode === "custom" ? customTotalCents(dollars) : null;
  const customerLine =
    mode === "custom"
      ? schedulePriceLine({ cents: ownCents, perPerson: false, maxGuests: Number(maxGuests) || 2, partySize: fixedPartySize(category) })
      : categoryCopy;

  return (
    <div className="max-w-xl space-y-3 rounded-2xl border border-white/10 bg-[#0c1424] p-4">
      <p className="text-[12px] text-white/45">Dinner is $450 total for 1 or 2 guests. Nightclub is $500 total for 1 guest. Yacht is the listing total for 1 guest. A price you set is the total for one booking of this event only.</p>
      <fieldset className="space-y-2">
        <legend className="text-[12px] text-white/50">Price</legend>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="radio" name="price-mode" checked={mode === "category"} onChange={() => setMode("category")} />
          Use standard price
          <span className="text-white/45">({categoryCopy})</span>
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="radio" name="price-mode" checked={mode === "custom"} onChange={() => setMode("custom")} />
          Set my own price
        </label>
      </fieldset>
      {mode === "custom" ? (
        <label className="block text-[12px] text-white/50">Total price per booking (USD)
          <input className={`${inputClass} mt-1`} inputMode="decimal" value={dollars} onChange={(change) => setDollars(change.target.value)} placeholder="123" aria-label="Total price per booking (USD)" />
        </label>
      ) : (
        <p className="text-[12px] text-white/55">Customers pay the standard {category} price. Your own price replaces that for this event only.</p>
      )}
      {customerLine ? <p className="text-[15px] font-semibold text-white">{customerLine}</p> : null}
      <p className="text-[11px] text-white/35">Guests per booking is separate from the capacity on each time slot.</p>
      <label className="block text-[12px] text-white/50">Guests per booking
        <select className={`${inputClass} mt-1`} value={maxGuests} onChange={(change) => setMaxGuests(change.target.value)} aria-label="Guests per booking">
          <option value="2">2</option>
          <option value="1">1</option>
        </select>
      </label>
      <label className="block text-[12px] text-white/50">Listing capacity
        <input className={`${inputClass} mt-1`} inputMode="numeric" value={capacity} onChange={(change) => setCapacity(change.target.value.replace(/\D/g, ""))} />
      </label>
      {error ? <p className="text-[12px] text-rose-200">{error}</p> : null}
      {message ? <p className="text-[12px] text-emerald-200">{message}</p> : null}
      <button type="button" disabled={busy} onClick={() => void save()} className="h-10 rounded-xl bg-[#2563eb] px-4 text-[13px] font-semibold disabled:opacity-50">
        {busy ? "Saving…" : "Save pricing"}
      </button>
    </div>
  );
}

function MediaTab({ event, onSaved }: { event: EventRow; onSaved: (photo: string) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const photo = str(event.image_url);

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("eventId", str(event.id));
      body.set("photo", file);
      body.set("uploadSeq", String(Date.now()));
      const response = await fetch("/api/operator/events", { method: "POST", body });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; photoUrl?: string };
      if (!response.ok || payload.error || !payload.photoUrl) throw new Error(payload.error || "The photo did not upload.");
      onSaved(payload.photoUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The photo did not upload.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-xl rounded-2xl border border-white/10 bg-[#0c1424] p-4">
      {photo.startsWith("http") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="aspect-video w-full rounded-xl object-cover" />
      ) : (
        <div className="flex aspect-video items-center justify-center rounded-xl bg-white/5 text-sm text-white/40">No cover photo yet</div>
      )}
      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#2563eb] px-3 py-2 text-[13px] font-semibold">
        <Camera className="h-4 w-4" />
        {busy ? "Uploading…" : "Upload photo"}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
          className="sr-only"
          onChange={(change) => {
            const file = change.target.files?.[0];
            if (file) void upload(file);
            change.target.value = "";
          }}
        />
      </label>
      {error ? <p className="mt-2 text-[12px] text-rose-200">{error}</p> : null}
    </div>
  );
}

function VisibilityTab({ event, onChanged }: { event: EventRow; onChanged: () => void }) {
  const [error, setError] = useState("");
  const status = laneOf(event);
  async function run(action: "publish" | "unpublish" | "archive") {
    setError("");
    const response = await fetch("/api/operator/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, eventId: str(event.id) }),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok || payload.error) {
      setError(payload.error || "Could not update visibility.");
      return;
    }
    onChanged();
  }
  return (
    <div className="max-w-xl rounded-2xl border border-white/10 bg-[#0c1424] p-4">
      <p className="text-[13px] text-white/70">This listing is {status}.</p>
      <p className="mt-1 text-[12px] text-white/40">Publish uses the existing approve-and-publish actions. Archive hides it from Discover.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="h-10 rounded-xl bg-[#2563eb] px-3 text-[13px] font-semibold" onClick={() => void run("publish")}>Publish</button>
        <button type="button" className="h-10 rounded-xl border border-white/15 px-3 text-[13px]" onClick={() => void run("unpublish")}>Move to draft</button>
        <button type="button" className="h-10 rounded-xl border border-rose-400/40 px-3 text-[13px] text-rose-200" onClick={() => void run("archive")}>Archive</button>
      </div>
      {error ? <p className="mt-2 text-[12px] text-rose-200">{error}</p> : null}
      <p className="mt-3 text-[11px] text-white/30">Schedule on file: {readSchedule(event.availability)?.slots.length ?? 0} slots.</p>
    </div>
  );
}
