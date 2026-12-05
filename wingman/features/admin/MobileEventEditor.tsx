"use client";

import {
  displayCategoryFor,
  isoDateOnly,
  miamiDay,
  miamiTimeOptions,
  seedPrice,
  SERIF,
} from "@/features/admin/mobile-event-format";
import { fixedPartySize } from "@/lib/catalog/party-size";
import { categoryRate, customTotalCents, listingPriceMode } from "@/lib/catalog/pricing";
import { easternInputToIso, isoToEasternInput, isoToEasternTime } from "@/lib/events/phase2";
import { nextUploadSeq } from "@/lib/storage/photo-generation";
import { EventDeskTools } from "@/features/admin/EventDeskTools";
import { PhoneAdminHeader } from "@/features/admin/PhoneAdminChrome";
import { PhoneDatesTimes } from "@/features/admin/PhoneDatesTimes";
import { draftMissingPhoto } from "@/lib/events/phone-desk";
import { categoryPresetTimes, readSchedule, schedulePriceLine, type EventSchedule } from "@/lib/events/availability";
import { Camera, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Venue = { id: string; name: string; official_url: string; area: string };

type FormState = {
  name: string;
  venueId: string;
  localDate: string;
  startTime: string;
  experienceCategory: string;
  category: string;
  dollars: string;
  priceType: string;
  priceMode: "category" | "custom";
  maxGuests: string;
  capacity: string;
  officialSource: string;
  description: string;
  endTime: string;
  musicGenre: string;
  ageRequirement: string;
  dressCode: string;
  includedCopy: string;
  extrasCopy: string;
  bookingCutoff: string;
  status: "draft" | "discovery_ready" | "bookable";
};

type FieldErrors = Partial<Record<"name" | "venue" | "date" | "time" | "price" | "photo" | "officialSource" | "capacity" | "maxGuests" | "cutoff", string>>;

const inputClass =
  "h-12 w-full rounded-xl border border-white/12 bg-[#0c1424] px-3 text-[16px] text-white outline-none focus:border-[#2563eb]/70";

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

function upcomingFriday(from = new Date()): string {
  for (let offset = 0; offset < 14; offset += 1) {
    const probe = new Date(from.getTime() + offset * 86_400_000);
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
  return "";
}

function customerPriceLine(form: FormState): string {
  const guests = Number(form.maxGuests) || 2;
  if (form.priceMode === "custom") {
    return schedulePriceLine({
      cents: customTotalCents(form.dollars),
      perPerson: false,
      maxGuests: guests,
      partySize: fixedPartySize(form.experienceCategory),
    });
  }
  const rate = categoryRate(form.experienceCategory);
  return schedulePriceLine({
    cents: rate?.cents ?? null,
    perPerson: Boolean(rate?.perPerson),
    maxGuests: guests,
    partySize: fixedPartySize(form.experienceCategory),
  });
}

function centsFromDollars(dollars: string): number | null | "invalid" {
  if (dollars.trim() === "") return null;
  const amount = Number(dollars);
  if (!Number.isFinite(amount)) return "invalid";
  const cents = Math.round(amount * 100);
  return Number.isInteger(cents) && cents >= 1 ? cents : "invalid";
}

function emptyForm(): FormState {
  const seed = seedPrice("nightclub");
  return {
    name: "",
    venueId: "",
    localDate: "",
    startTime: "23:00",
    experienceCategory: "nightclub",
    category: "Nightlife",
    dollars: "",
    priceType: "",
    priceMode: "category",
    maxGuests: seed.maxGuests,
    capacity: "",
    officialSource: "",
    description: "",
    endTime: "",
    musicGenre: "",
    ageRequirement: "21+",
    dressCode: "",
    includedCopy: "",
    extrasCopy: "",
    bookingCutoff: "",
    status: "draft",
  };
}

function formFromEvent(event: Record<string, unknown>): { form: FormState; priceTouched: boolean; photo: string } {
  const cents = event.experience_price_cents == null ? null : Number(event.experience_price_cents);
  const experience = str(event.experience_category) || "nightclub";
  const seed = seedPrice(experience);
  const hasPrice = cents != null && Number.isFinite(cents);
  const priceMode = experience === "pool_party"
    ? "custom"
    : listingPriceMode({
        slug: experience,
        experiencePriceCents: hasPrice ? cents : null,
        priceType: event.price_type,
      });
  let localDate = isoDateOnly(event.local_date);
  if (event.starts_at) {
    const start = new Date(String(event.starts_at));
    if (!Number.isNaN(start.getTime())) localDate = miamiDay(start);
  }
  const discovery = str(event.discovery_status);
  const status: FormState["status"] =
    discovery === "bookable" ? "bookable" : discovery === "discovery_ready" ? "discovery_ready" : "draft";
  const photo = str(event.image_url).trim();
  return {
    priceTouched: priceMode === "custom",
    photo: photo && !photo.startsWith("data:") ? photo : "",
    form: {
      name: str(event.name),
      venueId: str(event.venue_id),
      localDate,
      startTime: isoToEasternTime(event.starts_at ? String(event.starts_at) : null) || "23:00",
      experienceCategory: experience,
      category: str(event.category) || displayCategoryFor(experience),
      dollars: priceMode === "custom" && hasPrice ? String(cents / 100) : "",
      priceType: priceMode === "custom" ? "per_booking" : "",
      priceMode,
      maxGuests: str(event.max_guests) || seed.maxGuests,
      capacity: str(event.capacity),
      officialSource: str(event.official_source_url),
      description: str(event.description),
      endTime: isoToEasternTime(event.ends_at ? String(event.ends_at) : null),
      musicGenre: str(event.music_genre),
      ageRequirement: str(event.age_requirement) || "21+",
      dressCode: str(event.dress_code),
      includedCopy: str(event.included_copy),
      extrasCopy: str(event.extras_copy),
      bookingCutoff: isoToEasternInput(event.booking_cutoff_at ? String(event.booking_cutoff_at) : null),
      status,
    },
  };
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div id={`field-${id}`}>
      <label className="block text-[13px] text-white/55" htmlFor={id}>
        {label}
      </label>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p className="mt-1 text-[12px] text-[#ffb4b4]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

export function MobileEventEditor({ mode, eventId }: { mode: "create" | "edit"; eventId?: string }) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [original, setOriginal] = useState<FormState | null>(null);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [addingVenue, setAddingVenue] = useState(false);
  const [venueDraft, setVenueDraft] = useState({ name: "", neighborhood: "", officialUrl: "" });
  const [archived, setArchived] = useState(false);
  const [priceTouched, setPriceTouched] = useState(false);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const priceDetailsRef = useRef<HTMLDetailsElement>(null);
  const moreDetailsRef = useRef<HTMLDetailsElement>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState("");
  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [scheduleDate, setScheduleDate] = useState("");
  const [step, setStep] = useState<"details" | "price" | "times">("details");
  const [soldByKey, setSoldByKey] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(mode === "edit");
  const [busy, setBusy] = useState(false);
  const times = useMemo(() => miamiTimeOptions(form.startTime), [form.startTime]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [directoryResponse, eventsResponse] = await Promise.all([
          fetch("/api/operator/directory"),
          fetch("/api/operator/events?demand=1"),
        ]);
        if (!directoryResponse.ok) {
          throw new Error(directoryResponse.status === 401 || directoryResponse.status === 403 ? "Sign in as a Wingman admin." : "Venues could not load.");
        }
        const directory = (await directoryResponse.json()) as { venues?: Array<Record<string, unknown>> };
        const nextVenues = (directory.venues ?? [])
          .map((venue) => ({
            id: str(venue.id),
            name: str(venue.name),
            official_url: str(venue.official_url),
            area: str(venue.area || venue.neighborhood || "Miami"),
          }))
          .filter((venue) => venue.id && venue.name)
          .sort((a, b) => a.name.localeCompare(b.name));
        if (cancelled) return;
        const eventsPayload = eventsResponse.ok
          ? ((await eventsResponse.json()) as {
              events?: Array<Record<string, unknown>>;
              slotDemand?: Record<string, Record<string, number>>;
              guestCounts?: Record<string, Record<string, number>>;
            })
          : { events: [] as Array<Record<string, unknown>> };
        const listedEvents = eventsPayload.events ?? [];
        // Same venue list as the operator desk: directory rooms, plus any venue already on an event.
        for (const row of listedEvents) {
          const id = str(row.venue_id);
          if (id && !nextVenues.some((venue) => venue.id === id)) {
            nextVenues.push({
              id,
              name: str(row.venue_name) || "Current venue",
              official_url: str(row.official_source_url),
              area: str(row.area || row.neighborhood || "Miami"),
            });
          }
        }
        nextVenues.sort((a, b) => a.name.localeCompare(b.name));
        setVenues(nextVenues);
        if (mode === "edit") {
          if (!eventsResponse.ok) {
            throw new Error("This event could not load.");
          }
          const event = listedEvents.find((row) => str(row.id) === eventId);
          if (!event) throw new Error("That event is not on the desk.");
          const filled = formFromEvent(event);
          setForm(filled.form);
          setOriginal(filled.form);
          setPriceTouched(filled.priceTouched);
          setPhotoPreview(filled.photo);
          setRecord(event);
          const savedSchedule = readSchedule(event.availability);
          const requested = new URLSearchParams(window.location.search).get("date");
          setScheduleDate(requested || savedSchedule?.slots[0]?.date || filled.form.localDate);
          const requestedStep = new URLSearchParams(window.location.search).get("step");
          if (requestedStep === "price" || requestedStep === "times" || requestedStep === "details") setStep(requestedStep);
          if (eventId) setSoldByKey(eventsPayload.guestCounts?.[eventId] ?? eventsPayload.slotDemand?.[eventId] ?? {});
          setArchived(Boolean(event.hidden_at) || event.archived === true);
        }
        const search = new URLSearchParams(window.location.search);
        if (search.get("photoError") === "1") {
          setBanner("The event was saved, but the cover photo did not upload. Choose it again and tap Save changes.");
        } else if (search.get("notice") === "next-week") {
          setBanner("Copied for next week. This draft is unpublished.");
        }
      } catch (reason) {
        if (!cancelled) setBanner(reason instanceof Error ? reason.message : "Could not load this event.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, mode]);

  function patch(partial: Partial<FormState>) {
    setForm((current) => ({ ...current, ...partial }));
  }

  function chooseVenue(id: string) {
    const next = venues.find((venue) => venue.id === id);
    const previous = venues.find((venue) => venue.id === form.venueId);
    setForm((current) => ({
      ...current,
      venueId: id,
      officialSource:
        !current.officialSource || current.officialSource === (previous?.official_url ?? "")
          ? next?.official_url ?? ""
          : current.officialSource,
    }));
    setErrors((current) => ({ ...current, venue: undefined }));
  }

  function chooseCategory(experienceCategory: string) {
    const seed = seedPrice(experienceCategory);
    setForm((current) => ({
      ...current,
      experienceCategory,
      category: categoryTouched ? current.category : displayCategoryFor(experienceCategory),
      priceMode: experienceCategory === "pool_party" ? "custom" : current.priceMode,
      dollars: experienceCategory === "pool_party" || current.priceMode === "custom" ? current.dollars : "",
      priceType: experienceCategory === "pool_party" || current.priceMode === "custom" ? "per_booking" : "",
      maxGuests: fixedPartySize(experienceCategory) === 1 ? "1" : current.maxGuests || seed.maxGuests,
    }));
  }

  function validate(intent: string = "save"): FieldErrors {
    const next: FieldErrors = {};
    if (!form.name.trim()) next.name = "Event name is required.";
    if (!form.venueId) next.venue = "Select a venue.";
    if ((intent === "publish" || intent === "save") && !/^\d{4}-\d{2}-\d{2}$/.test(form.localDate)) next.date = "Date is required.";
    else if (form.localDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.localDate)) next.date = "Date is required.";
    if (intent === "publish" && !form.startTime) next.time = "Start time is required.";
    const venue = venues.find((item) => item.id === form.venueId);
    const source = form.officialSource.trim() || venue?.official_url || "";
    if (!/^https?:\/\//i.test(source)) {
      next.officialSource = "Add an official source URL starting with http:// or https://. This venue has none on file.";
    }
    const needsCustomPrice = step === "price" || intent === "publish";
    if (needsCustomPrice && (form.priceMode === "custom" || form.experienceCategory === "pool_party")) {
      const cents = centsFromDollars(form.dollars);
      if (cents == null || cents === "invalid") {
        next.price = form.experienceCategory === "pool_party"
          ? "Set a price for this Pool Party before publishing. Pool Party has no standard fare."
          : "Enter the custom total in dollars.";
      }
    }
    if (form.capacity.trim() !== "" && !/^\d+$/.test(form.capacity.trim())) next.capacity = "Capacity must be a whole number.";
    if (form.maxGuests.trim() !== "" && !["1", "2"].includes(form.maxGuests.trim())) next.maxGuests = "Max guests must be 1 or 2.";
    if (form.bookingCutoff && !easternInputToIso(form.bookingCutoff)) next.cutoff = "Booking cutoff is not a valid date.";
    if (photoFile && photoFile.size > 20 * 1024 * 1024) next.photo = "This photo is too large. The limit is 20 MB.";
    if (photoFile?.type && !/^(image\/(jpeg|jpg|png|webp|heic|heif))?$/i.test(photoFile.type) && !photoFile.name.toLowerCase().endsWith(".heic") && !photoFile.name.toLowerCase().endsWith(".heif")) {
      next.photo = "Use a JPEG, PNG, WebP, or iPhone HEIC photo.";
    }
    return next;
  }

  function showErrors(next: FieldErrors) {
    setErrors(next);
    if (next.officialSource || next.capacity || next.cutoff) {
      if (moreDetailsRef.current) moreDetailsRef.current.open = true;
    }
    if (next.price || next.maxGuests) {
      if (priceDetailsRef.current) priceDetailsRef.current.open = true;
    }
    const first = Object.entries(next).find(([, message]) => message)?.[0];
    if (first) {
      window.setTimeout(() => document.getElementById(`field-${first}`)?.scrollIntoView({ block: "center" }), 0);
    }
  }

  async function uploadPhoto(id: string, file: File): Promise<string | null> {
    const body = new FormData();
    body.set("eventId", id);
    body.set("photo", file);
    body.set("uploadSeq", nextUploadSeq());
    const response = await fetch("/api/operator/events", { method: "POST", body });
    const payload = await readJson(response);
    if (!response.ok || payload.error) return str(payload.error) || "The cover photo did not upload.";
    return null;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const intent = submitter instanceof HTMLButtonElement ? submitter.value : "save";
    const nextErrors = validate(intent);
    if (intent === "publish" && form.experienceCategory === "pool_party") {
      const cents = centsFromDollars(form.dollars);
      if (form.priceMode !== "custom" || typeof cents !== "number") {
        nextErrors.price = "Set a price for this Pool Party before publishing. Pool Party has no standard fare.";
      }
    }
    if (Object.values(nextErrors).some(Boolean)) {
      showErrors(nextErrors);
      setBanner(Object.values(nextErrors).filter(Boolean).join(" "));
      return;
    }
    setErrors({});
    setBusy(true);
    setBanner("");
    try {
      if (mode === "create") {
        await createEvent(intent === "publish");
      } else if (intent === "publish") {
        await saveExisting(true);
      } else {
        await saveExisting(false);
      }
    } catch (reason) {
      setBanner(reason instanceof Error ? reason.message : "Could not save this event.");
    } finally {
      setBusy(false);
    }
  }

  async function createEvent(publish: boolean) {
    const venue = venues.find((item) => item.id === form.venueId);
    if (!venue) throw new Error("Select a venue.");
    const cents = centsFromDollars(form.dollars);
    const source = form.officialSource.trim() || venue.official_url;
    const cutoff = form.bookingCutoff ? easternInputToIso(form.bookingCutoff) : null;
    const response = await fetch("/api/operator/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_event",
        name: form.name.trim(),
        venueName: venue.name,
        localDate: form.localDate || upcomingFriday(),
        localTimeText: form.startTime || categoryPresetTimes(form.experienceCategory)[0] || "19:00",
        endTime: form.endTime || undefined,
        officialSourceUrl: source,
        category: form.category.trim() || displayCategoryFor(form.experienceCategory),
        area: venue.area || "Miami",
        ageRequirement: form.ageRequirement.trim() || "21+",
        experienceCategory: form.experienceCategory || undefined,
        ...((form.priceMode === "custom" || form.experienceCategory === "pool_party") && typeof cents === "number"
          ? { experiencePriceCents: cents, priceType: "per_booking" as const }
          : {}),
        capacity: form.capacity.trim() || undefined,
        maxGuests: fixedPartySize(form.experienceCategory) === 1 ? "1" : form.maxGuests.trim() || undefined,
        bookingCutoffAt: cutoff ?? undefined,
        includedCopy: form.includedCopy.trim() || undefined,
        extrasCopy: form.extrasCopy.trim() || undefined,
        description: form.description.trim() || undefined,
        musicGenre: form.musicGenre.trim() || undefined,
        dressCode: form.dressCode.trim() || undefined,
        publish,
      }),
    });
    const payload = await readJson(response);
    if (!response.ok || payload.error) {
      const message = str(payload.error) || "Could not create the event.";
      if (/official source/i.test(message)) {
        setErrors({ officialSource: message });
        if (moreDetailsRef.current) moreDetailsRef.current.open = true;
      }
      throw new Error(message);
    }
    const id = str(payload.eventId);
    if (!id) throw new Error("The event was created, but its id did not come back.");
    if (photoFile) {
      const photoError = await uploadPhoto(id, photoFile);
      if (photoError) {
        router.replace(`/admin/events/${id}?photoError=1`);
        return;
      }
    }
    router.push(publish ? "/admin" : `/admin/events/${id}`);
  }

  async function saveExisting(publish: boolean, stay = false) {
    if (!eventId || !original) throw new Error("This event is still loading.");
    const cents = centsFromDollars(form.dollars);
    const body: Record<string, unknown> = {
      action: "update",
      eventId,
      name: form.name.trim() || undefined,
      category: form.category.trim() || undefined,
      experienceCategory: form.experienceCategory || null,
      experienceCurrency: "usd",
      ageRequirement: form.ageRequirement.trim() || undefined,
      dressCode: form.dressCode.trim() || undefined,
      musicGenre: form.musicGenre.trim() || undefined,
      description: form.description.trim() || null,
      includedCopy: form.includedCopy.trim() || null,
      extrasCopy: form.extrasCopy.trim() || null,
      ...(form.priceMode === "custom" && typeof cents === "number"
        ? { experiencePriceCents: cents, priceType: "per_booking" }
        : original?.priceMode === "custom"
          ? { experiencePriceCents: null, priceType: null }
          : {}),
      maxGuests:
        fixedPartySize(form.experienceCategory) === 1
          ? 1
          : form.maxGuests.trim() === ""
            ? null
            : Number(form.maxGuests),
      capacity: form.capacity.trim() === "" ? null : Number(form.capacity),
    };
    if (form.officialSource.trim() && form.officialSource.trim() !== original.officialSource) {
      body.officialSourceUrl = form.officialSource.trim();
    }
    if (form.bookingCutoff !== original.bookingCutoff) {
      body.bookingCutoffAt = form.bookingCutoff ? easternInputToIso(form.bookingCutoff) : null;
    }
    if (form.localDate !== original.localDate) body.localDate = form.localDate;
    if (form.startTime !== original.startTime && form.startTime) body.startTime = form.startTime;
    if (form.endTime !== original.endTime) body.endTime = form.endTime || null;
    if (form.venueId !== original.venueId && form.venueId) body.venueId = form.venueId;
    const response = await fetch("/api/operator/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await readJson(response);
    if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not save this event.");
    if (photoFile) {
      const photoError = await uploadPhoto(eventId, photoFile);
      if (photoError) throw new Error(photoError);
    }
    if (publish) {
      const published = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "publish", eventId }),
      });
      const publishedPayload = await readJson(published);
      if (!published.ok || publishedPayload.error) {
        throw new Error(str(publishedPayload.error) || "Saved, but Publish did not complete.");
      }
    }
    if (!stay) router.push("/admin");
  }

  async function saveVenue() {
    setBusy(true);
    setBanner("");
    try {
      const response = await fetch("/api/operator/directory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          name: venueDraft.name,
          neighborhood: venueDraft.neighborhood,
          officialUrl: venueDraft.officialUrl,
          city: "Miami",
        }),
      });
      const payload = await readJson(response);
      if (!response.ok || payload.error) throw new Error(str(payload.error) || "Could not save the venue.");
      const id = str(payload.id);
      if (!id) throw new Error("The venue was saved, but its id did not come back.");
      const savedName = venueDraft.name.trim();
      setVenues((current) => {
        const next = current.filter((venue) => venue.id !== id);
        next.push({
          id,
          name: savedName,
          official_url: venueDraft.officialUrl.trim(),
          area: venueDraft.neighborhood.trim() || "Miami",
        });
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
      chooseVenue(id);
      setAddingVenue(false);
      setVenueDraft({ name: "", neighborhood: "", officialUrl: "" });
      setBanner(`${savedName} is selected. The rest of this event is unchanged.`);
    } catch (reason) {
      setBanner(reason instanceof Error ? reason.message : "Could not save the venue.");
    } finally {
      setBusy(false);
    }
  }

  async function runAction(action: "approve" | "publish" | "pause" | "resume" | "delete") {
    if (!eventId && action !== "publish") return;
    if (action === "delete" && !window.confirm("Delete this event? Existing bookings and payments stay on record.")) return;
    if (action === "publish") {
      const nextErrors = validate("publish");
      if (form.experienceCategory === "pool_party") {
        const cents = centsFromDollars(form.dollars);
        if (form.priceMode !== "custom" || typeof cents !== "number") {
          nextErrors.price = "Set a price for this Pool Party before publishing. Pool Party has no standard fare.";
        }
      }
      if (Object.values(nextErrors).some(Boolean)) {
        showErrors(nextErrors);
        setBanner(Object.values(nextErrors).filter(Boolean).join(" "));
        return;
      }
    }
    setBusy(true);
    setBanner("");
    try {
      if (action === "publish") {
        if (mode === "create") await createEvent(true);
        else await saveExisting(true);
        return;
      }
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, eventId }),
      });
      const payload = await readJson(response);
      if (!response.ok || payload.error) throw new Error(str(payload.error) || "That action did not complete.");
      if (action === "approve") {
        setRecord((current) => (current ? { ...current, import_status: "approved" } : current));
        setBanner("Import approved. Publish is ready when the listing has a venue, date, and price.");
      }
      if (action === "pause") {
        setRecord((current) => (current ? { ...current, booking_status_note: "BOOKINGS_PAUSED" } : current));
        setBanner("Paused. New bookings are stopped, including a direct Book Now link.");
      }
      if (action === "resume") {
        setRecord((current) => (current ? { ...current, booking_status_note: "" } : current));
        setBanner("Bookings are open again for this event.");
      }
      if (action === "delete") router.push("/admin/events");
    } catch (reason) {
      setBanner(reason instanceof Error ? reason.message : "That action did not complete.");
    } finally {
      setBusy(false);
    }
  }

  function onPhoto(file: File | null) {
    setPhotoFile(file);
    setErrors((current) => ({ ...current, photo: undefined }));
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPhotoPreview((current) => {
      if (current.startsWith("blob:")) URL.revokeObjectURL(current);
      return url;
    });
  }

  const title = mode === "create" ? "Add event" : "Edit event";
  const line = customerPriceLine(form);
  const venue = venues.find((item) => item.id === form.venueId);
  const needsSource = Boolean(form.venueId) && !venue?.official_url;

  if (!loading && step === "times" && record && eventId) {
    return (
      <PhoneDatesTimes
        event={{ ...record, experience_category: form.experienceCategory || record.experience_category, name: form.name || record.name, image_url: photoPreview || record.image_url }}
        date={scheduleDate || form.localDate || upcomingFriday()}
        soldByKey={soldByKey}
        onSaved={(schedule: EventSchedule, day: string) => {
          setRecord((current) => (current ? { ...current, availability: schedule } : current));
          setScheduleDate(day);
        }}
      />
    );
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="mx-auto min-h-dvh w-full max-w-[430px] overflow-x-hidden bg-[#070b16] pb-[calc(12rem+env(safe-area-inset-bottom))]">
      <PhoneAdminHeader backHref="/admin" />
      <div className="flex items-center gap-2 px-4 pt-4">
        <button
          type="button"
          aria-label="Back to dashboard"
          onClick={() => router.push("/admin")}
          className="flex h-10 w-10 items-center justify-center rounded-full text-white"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <h1 className="text-[34px] leading-none text-[#f4e7c8]" style={SERIF}>
          {title}
        </h1>
      </div>
      {banner ? <p className="mx-4 mt-4 rounded-xl border border-rose-300/30 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-100" role="alert">{banner}</p> : null}
      {loading ? <p className="mt-6 text-sm text-white/45">Loading event…</p> : null}
      {loading ? null : (
      <>
      <>
      <div className="relative mx-4 mt-5 overflow-hidden rounded-2xl border border-white/10 bg-[#0c1424]">
        {photoPreview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoPreview} alt="" className="aspect-[16/9] w-full object-cover" />
        ) : (
          <div className="flex aspect-[16/9] items-center justify-center text-[13px] text-white/35">No cover photo yet</div>
        )}
        <label className="absolute bottom-3 right-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-[12px] font-semibold text-white">
          <Camera className="h-3.5 w-3.5" aria-hidden />
          {photoPreview ? "Change photo" : "Add photo"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(event) => {
              onPhoto(event.target.files?.[0] ?? null);
              event.target.value = "";
            }}
          />
        </label>
      </div>
      <div id="field-photo" className="px-4">
        {errors.photo ? <p className="mt-1 text-[12px] text-[#ffb4b4]" role="alert">{errors.photo}</p> : null}
        {!photoPreview && (mode === "create" || draftMissingPhoto(record ?? { discovery_status: "draft" })) ? (
          <p className="mt-2 text-[13px] text-amber-200" role="status">Missing photo. You can still publish this draft.</p>
        ) : null}
      </div>

      <div className="mt-5 space-y-4 px-4">
        <Field id="name" label="Event name" error={errors.name}>
          <input id="name" className={inputClass} value={form.name} onChange={(event) => patch({ name: event.target.value })} />
        </Field>
        <Field id="venue" label="Venue" error={errors.venue}>
          <div className="flex gap-2">
            <select id="venue" className={inputClass} value={form.venueId} onChange={(event) => chooseVenue(event.target.value)}>
              <option value="">Select a venue</option>
              {venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => setAddingVenue((open) => !open)} className="h-12 shrink-0 rounded-xl border border-white/15 px-3 text-[14px] font-semibold">
              + Add venue
            </button>
          </div>
          {addingVenue ? (
            <div className="mt-3 space-y-2 rounded-xl border border-white/10 p-3">
              <input className={inputClass} placeholder="Venue name" value={venueDraft.name} onChange={(event) => setVenueDraft((current) => ({ ...current, name: event.target.value }))} />
              <input className={inputClass} placeholder="Neighborhood" value={venueDraft.neighborhood} onChange={(event) => setVenueDraft((current) => ({ ...current, neighborhood: event.target.value }))} />
              <input className={inputClass} placeholder="https:// official site" value={venueDraft.officialUrl} onChange={(event) => setVenueDraft((current) => ({ ...current, officialUrl: event.target.value }))} />
              <button type="button" disabled={busy} onClick={() => void saveVenue()} className="h-11 w-full rounded-xl bg-[#2563eb] text-[15px] font-semibold disabled:opacity-50">
                Save venue
              </button>
            </div>
          ) : null}
        </Field>
        <Field id="experience" label="Category">
          <select id="experience" className={inputClass} value={form.experienceCategory} onChange={(event) => chooseCategory(event.target.value)}>
            <option value="dinner">Dinner</option>
            <option value="nightclub">Nightclub</option>
            <option value="yacht">Yacht</option>
            <option value="pool_party">Pool Party</option>
          </select>
        </Field>
        {form.experienceCategory === "pool_party" ? (
          <p className="text-[13px] text-white/55">Pool Party uses the price you set for this event. There is no standard fare.</p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Field id="date" label="Date" error={errors.date}>
            <input id="date" type="date" className={inputClass} value={form.localDate} onChange={(event) => patch({ localDate: event.target.value })} />
          </Field>
          <Field id="time" label="Time" error={errors.time}>
            <select id="time" className={inputClass} value={form.startTime} onChange={(event) => patch({ startTime: event.target.value })}>
              {times.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field id="capacity" label="Capacity" error={errors.capacity}>
          <input id="capacity" inputMode="numeric" className={inputClass} value={form.capacity} placeholder="Open seats for this event" onChange={(event) => patch({ capacity: event.target.value })} />
        </Field>
        {needsSource || errors.officialSource ? (
          <Field id="officialSource" label="Official source URL" error={errors.officialSource}>
            <input id="officialSource" className={inputClass} value={form.officialSource} placeholder="https://" onChange={(event) => patch({ officialSource: event.target.value })} />
          </Field>
        ) : null}
      </div>
      </>

      <div className="mt-5 space-y-4 px-4">
          <fieldset className="space-y-3">
            <legend className="text-[15px] font-medium">Price</legend>
            {form.experienceCategory === "pool_party" ? (
              <p className="text-[15px] text-white/70">Pool Party has no standard fare. Set the total for this event.</p>
            ) : (
              <>
                <label className="flex items-center gap-2 text-[16px]">
                  <input type="radio" name="mobile-price-mode" checked={form.priceMode === "category"} onChange={() => patch({ priceMode: "category", dollars: "", priceType: "" })} />
                  Use standard price
                </label>
                <label className="flex items-center gap-2 text-[16px]">
                  <input
                    type="radio"
                    name="mobile-price-mode"
                    checked={form.priceMode === "custom"}
                    onChange={() => {
                      setPriceTouched(true);
                      patch({ priceMode: "custom", priceType: "per_booking" });
                    }}
                  />
                  Set my own price
                </label>
              </>
            )}
          </fieldset>
          {form.experienceCategory === "pool_party" || form.priceMode === "custom" ? (
            <Field id="price" label="Total price per booking (USD)" error={errors.price}>
              <input
                id="price"
                inputMode="decimal"
                aria-label="Total price per booking (USD)"
                className="h-16 w-full rounded-2xl border border-white/12 bg-[#0c1424] px-4 text-[32px] font-semibold text-white outline-none"
                value={form.dollars}
                placeholder="0"
                onChange={(event) => {
                  setPriceTouched(true);
                  patch({ dollars: event.target.value, priceMode: "custom", priceType: "per_booking" });
                }}
              />
            </Field>
          ) : (
            <p className="text-[13px] text-white/45">Dinner is $450 total for 1 or 2 guests. Nightclub is $500 total for 1 guest. Yacht is the listing total for 1 guest. Your own price replaces that for this event only.</p>
          )}
          <div>
            <p className="text-[13px] text-white/55">Guests per booking</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["1", "2"] as const).map((count) => {
                const locked = fixedPartySize(form.experienceCategory) === 1;
                const selected = locked ? count === "1" : form.maxGuests === count;
                return (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={selected}
                    disabled={locked && count === "2"}
                    onClick={() => patch({ maxGuests: count })}
                    className={`h-14 rounded-2xl border text-[16px] font-semibold ${selected ? "border-[#3EC6FF] bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white" : "border-white/15 text-white"} disabled:opacity-40`}
                  >
                    {count === "1" ? "1 guest" : "2 guests"}
                  </button>
                );
              })}
            </div>
            {fixedPartySize(form.experienceCategory) === 1 ? (
              <p className="mt-2 text-[12px] text-white/40">Nightclub and yacht are exactly 1 guest.</p>
            ) : null}
          </div>
          {line ? <p className="text-[18px] font-semibold">{line}</p> : null}
          <p className="text-[12px] text-white/35">This is the line customers see. It is separate from how many people a time slot can hold.</p>
        </div>

      {eventId ? (
        <div className="mt-5 space-y-3 px-4">
          <Link href={`/admin/events/${eventId}/door`} className="flex h-12 w-full items-center justify-center rounded-xl border border-white/15 text-[16px] font-semibold">
            Door list
          </Link>
          <EventDeskTools
            eventId={eventId}
            missingPhoto={!photoPreview && draftMissingPhoto(record ?? {})}
            variant="actions"
            onDuplicated={(id) => router.push(`/admin/events/${id}?notice=next-week`)}
          />
          <button type="button" onClick={() => setStep("times")} className="h-12 w-full rounded-xl border border-white/15 text-[15px] font-semibold">
            Dates & times
          </button>
          {str(record?.import_status) !== "approved" ? (
            <button type="button" disabled={busy} onClick={() => void runAction("approve")} className="h-12 w-full rounded-xl border border-[#3EC6FF] text-[15px] font-semibold text-[#ffd0e4] disabled:opacity-50">
              Approve import
            </button>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => void runAction(str(record?.booking_status_note).startsWith("BOOKINGS_PAUSED") ? "resume" : "pause")} className="h-11 rounded-xl border border-white/15 text-[14px] font-semibold">
              {str(record?.booking_status_note).startsWith("BOOKINGS_PAUSED") ? "Resume" : "Pause"}
            </button>
            <button type="button" disabled={busy} onClick={() => void runAction("delete")} className="h-11 rounded-xl border border-white/15 text-[14px] font-semibold">
              Delete
            </button>
          </div>
        </div>
      ) : null}

      <div
        className="fixed inset-x-0 z-40 border-t border-white/10 bg-[#070b16]/95 px-4 pt-3 backdrop-blur-xl lg:left-[232px]"
        style={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))", paddingBottom: "0.75rem" }}
      >
        <div className="mx-auto flex max-w-[430px] flex-col gap-2">
          <button type="submit" name="intent" value="publish" disabled={busy || loading} className="h-12 w-full rounded-xl bg-[#2563eb] text-[16px] font-semibold text-white disabled:opacity-50">
            {busy ? "Saving…" : "Publish"}
          </button>
          <button type="submit" name="intent" value="save" disabled={busy || loading} className="h-11 w-full rounded-xl border border-white/15 text-[15px] font-semibold disabled:opacity-50">
            {busy ? "Saving…" : mode === "create" ? "Save draft" : "Save changes"}
          </button>
        </div>
      </div>
      </>
      )}
    </form>
  );
}
