/**
 * Persist place matches and the short-lived Google hours cache.
 * Open booking never reads these rows. A database miss leaves hours unconfirmed.
 */

import { getPool } from "@/lib/db";
import { fetchGoogleHours, googlePlacesConfigured, searchGooglePlaces } from "@/lib/places/google";
import {
  googleCacheUsable,
  periodsFromGoogle,
  periodsFromWeeklyMap,
  type HoursPeriod,
} from "@/lib/places/hours";
import { decidePlaceMatch, venueQueryFingerprint, type PlaceCandidate } from "@/lib/places/match-decision";
import type { HoursBook } from "@/lib/events/booking-choices";
import { publicSourceName, type ScheduleStatus } from "@/lib/events/source-schedule";
import { isManualAdminListing } from "@/lib/events/sync-policy";

const columnCache = new Map<string, boolean>();

export async function hasColumn(table: string, column: string): Promise<boolean> {
  const key = `${table}.${column}`;
  const cached = columnCache.get(key);
  if (cached != null) return cached;
  try {
    const result = await getPool().query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
      [table, column],
    );
    const ok = result.rows.length > 0;
    columnCache.set(key, ok);
    return ok;
  } catch {
    columnCache.set(key, false);
    return false;
  }
}

export async function placeSchemaReady(): Promise<boolean> {
  return hasColumn("venues", "google_place_id");
}

type VenueScheduleRow = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  operatingHours: unknown;
  googlePlaceId: string | null;
  matchStatus: string | null;
  fingerprint: string | null;
  hoursLocked: boolean;
  hoursDisplay: HoursCache | null;
  businessStatus: string | null;
  schema: boolean;
};

type HoursCache = {
  source?: string;
  attribution?: string;
  timezone?: string;
  fetchedAt?: string;
  regularPeriods?: HoursPeriod[];
  currentPeriods?: HoursPeriod[];
  businessStatus?: string | null;
};

function asCache(value: unknown): HoursCache | null {
  if (!value || typeof value !== "object") return null;
  return value as HoursCache;
}

async function loadVenue(venueId: string): Promise<VenueScheduleRow | null> {
  const schema = await placeSchemaReady();
  const extra = schema
    ? `, google_place_id, place_match_status, place_query_fingerprint, COALESCE(hours_locked, false) AS hours_locked,
         hours_display, business_status`
    : "";
  try {
    const result = await getPool().query(
      `SELECT id::text, name, address, city, latitude, longitude, operating_hours ${extra}
       FROM venues WHERE id = $1::uuid`,
      [venueId],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name ?? ""),
      address: row.address ? String(row.address) : null,
      city: row.city ? String(row.city) : null,
      latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude),
      operatingHours: row.operating_hours,
      googlePlaceId: row.google_place_id ? String(row.google_place_id) : null,
      matchStatus: row.place_match_status ? String(row.place_match_status) : null,
      fingerprint: row.place_query_fingerprint ? String(row.place_query_fingerprint) : null,
      hoursLocked: row.hours_locked === true,
      hoursDisplay: asCache(row.hours_display),
      businessStatus: row.business_status ? String(row.business_status) : null,
      schema,
    };
  } catch {
    return null;
  }
}

export type MatchOutcome = {
  status: "reused" | "matched" | "ambiguous" | "unresolved" | "failed" | "skipped";
  placeLookup: boolean;
  placeId: string | null;
  reason?: string;
};

export async function matchVenue(venueId: string, opts?: { force?: boolean }): Promise<MatchOutcome> {
  const venue = await loadVenue(venueId);
  if (!venue) return { status: "skipped", placeLookup: false, placeId: null, reason: "missing_venue" };
  if (!venue.schema) return { status: "skipped", placeLookup: false, placeId: null, reason: "migration_060_not_applied" };
  const fingerprint = venueQueryFingerprint(venue);
  if (
    !opts?.force &&
    venue.fingerprint === fingerprint &&
    venue.matchStatus === "matched" &&
    venue.googlePlaceId
  ) {
    return { status: "reused", placeLookup: false, placeId: venue.googlePlaceId };
  }
  if (!opts?.force && venue.fingerprint === fingerprint && venue.matchStatus === "ambiguous") {
    return { status: "ambiguous", placeLookup: false, placeId: null };
  }
  if (!googlePlacesConfigured()) {
    return { status: "skipped", placeLookup: false, placeId: venue.googlePlaceId, reason: "missing_key" };
  }
  const city = venue.city?.trim() || "Miami";
  const textQuery = [venue.name, venue.address, city, "FL"].filter(Boolean).join(", ");
  const found = await searchGooglePlaces({
    textQuery,
    latitude: venue.latitude,
    longitude: venue.longitude,
  });
  if (!found.ok) {
    if (venue.googlePlaceId) return { status: "reused", placeLookup: true, placeId: venue.googlePlaceId, reason: found.reason };
    if (found.reason !== "quota" && found.reason !== "timeout") {
      await markMatch(venue.id, fingerprint, "failed", null, []);
    }
    return { status: "failed", placeLookup: true, placeId: venue.googlePlaceId, reason: found.reason };
  }
  const decision = decidePlaceMatch({
    name: venue.name,
    address: venue.address,
    latitude: venue.latitude,
    longitude: venue.longitude,
    candidates: found.places.map((place) => ({
      placeId: place.placeId,
      name: place.name,
      formattedAddress: place.formattedAddress,
      latitude: place.latitude,
      longitude: place.longitude,
      businessStatus: place.businessStatus,
    })),
  });
  if (decision.status === "matched") {
    await markMatch(venue.id, fingerprint, "matched", decision.candidate.placeId, []);
    if (venue.latitude == null || venue.longitude == null) {
      await getPool().query(
        `UPDATE venues SET latitude = COALESCE(latitude, $2), longitude = COALESCE(longitude, $3) WHERE id = $1::uuid`,
        [venue.id, decision.candidate.latitude, decision.candidate.longitude],
      );
    }
    return { status: "matched", placeLookup: true, placeId: decision.candidate.placeId };
  }
  if (decision.status === "ambiguous") {
    await markMatch(venue.id, fingerprint, "ambiguous", null, decision.candidates);
    return { status: "ambiguous", placeLookup: true, placeId: null };
  }
  await markMatch(venue.id, fingerprint, "unresolved", null, []);
  return { status: "unresolved", placeLookup: true, placeId: null };
}

async function markMatch(
  venueId: string,
  fingerprint: string,
  status: "matched" | "ambiguous" | "unresolved" | "failed",
  placeId: string | null,
  candidates: PlaceCandidate[],
) {
  await getPool().query(
    `UPDATE venues SET
       google_place_id = $2,
       place_match_status = $3,
       place_match_candidates = $4::jsonb,
       place_query_fingerprint = $5,
       place_matched_at = CASE WHEN $3 = 'matched' THEN now() ELSE place_matched_at END
     WHERE id = $1::uuid`,
    [venueId, placeId, status, JSON.stringify(candidates), fingerprint],
  );
}

export async function refreshVenueHours(venueId: string, opts?: { force?: boolean }): Promise<{ refreshed: boolean; reason?: string }> {
  const venue = await loadVenue(venueId);
  if (!venue?.schema) return { refreshed: false, reason: "migration_060_not_applied" };
  if (venue.hoursLocked) return { refreshed: false, reason: "locked" };
  if (!venue.googlePlaceId) return { refreshed: false, reason: "unmatched" };
  const usable = googleCacheUsable(venue.hoursDisplay?.fetchedAt);
  if (!opts?.force && usable === "fresh") return { refreshed: false, reason: "fresh" };
  if (!googlePlacesConfigured()) return { refreshed: false, reason: "missing_key" };
  const details = await fetchGoogleHours(venue.googlePlaceId);
  if (!details.ok) return { refreshed: false, reason: details.reason };
  const cache: HoursCache = {
    source: "google",
    attribution: "Google",
    timezone: details.hours.timezone || "America/New_York",
    fetchedAt: new Date().toISOString(),
    regularPeriods: periodsFromGoogle(details.hours.regularPeriods),
    currentPeriods: periodsFromGoogle(details.hours.currentPeriods),
    businessStatus: details.hours.businessStatus,
  };
  await getPool().query(
    `UPDATE venues SET
       hours_display = $2::jsonb,
       hours_display_expires_at = now() + interval '24 hours',
       business_status = $3
     WHERE id = $1::uuid AND COALESCE(hours_locked, false) = false`,
    [venueId, JSON.stringify(cache), details.hours.businessStatus],
  );
  return { refreshed: true };
}

export async function readHoursBook(venueId: string): Promise<HoursBook> {
  const venue = await loadVenue(venueId);
  if (!venue) return { known: false, source: "none", regular: [], current: [] };
  const weekly = periodsFromWeeklyMap(venue.operatingHours);
  if (venue.hoursLocked && weekly.length > 0) {
    return { known: true, source: "venue", regular: weekly, current: [], businessStatus: venue.businessStatus, placeId: venue.googlePlaceId };
  }
  if (!googlePlacesConfigured()) {
    return { known: false, source: "none", regular: [], current: [], businessStatus: venue.businessStatus, placeId: venue.googlePlaceId };
  }
  const cache = venue.hoursDisplay;
  const usable = googleCacheUsable(cache?.fetchedAt);
  if (cache && (usable === "fresh" || usable === "stale") && (cache.regularPeriods?.length || cache.currentPeriods?.length)) {
    return {
      known: true,
      source: "google",
      regular: cache.regularPeriods ?? [],
      current: cache.currentPeriods ?? [],
      businessStatus: cache.businessStatus ?? venue.businessStatus,
      placeId: venue.googlePlaceId,
    };
  }
  return { known: false, source: "none", regular: [], current: [], businessStatus: venue.businessStatus, placeId: venue.googlePlaceId };
}

export async function saveHoursOverride(venueId: string, hours: unknown): Promise<void> {
  const weekly = periodsFromWeeklyMap(hours);
  const stored = weekly.length ? hours : {};
  if (await placeSchemaReady()) {
    await getPool().query(
      `UPDATE venues SET operating_hours = $2::jsonb, hours_locked = true WHERE id = $1::uuid`,
      [venueId, JSON.stringify(stored)],
    );
    return;
  }
  await getPool().query(`UPDATE venues SET operating_hours = $2::jsonb WHERE id = $1::uuid`, [venueId, JSON.stringify(stored)]);
}

export async function restoreAutomaticHours(venueId: string): Promise<void> {
  if (await placeSchemaReady()) {
    await getPool().query(`UPDATE venues SET hours_locked = false WHERE id = $1::uuid`, [venueId]);
  }
  await refreshVenueHours(venueId, { force: true });
}

export async function chooseVenuePlace(venueId: string, placeId: string): Promise<void> {
  if (!(await placeSchemaReady())) throw new Error("Place matching storage is not installed. Migration 060 was not applied.");
  const clean = placeId.replace(/^places\//, "").trim();
  if (!clean) throw new Error("Choose a location.");
  await getPool().query(
    `UPDATE venues SET
       google_place_id = $2,
       place_match_status = 'matched',
       place_match_candidates = '[]'::jsonb,
       place_matched_at = now()
     WHERE id = $1::uuid`,
    [venueId, clean],
  );
  await refreshVenueHours(venueId, { force: true });
}

export async function unlockEventTime(eventId: string): Promise<void> {
  await getPool().query(
    `UPDATE events SET admin_locked_fields = (
       SELECT COALESCE(jsonb_agg(to_jsonb(value)), '[]'::jsonb)
       FROM jsonb_array_elements_text(COALESCE(admin_locked_fields, '[]'::jsonb)) AS value
       WHERE value NOT IN ('startsAt', 'localDate', 'localTimeText', 'endsAt')
     )
     WHERE id = $1::uuid`,
    [eventId],
  );
  if (await hasColumn("events", "schedule_locked")) {
    await getPool().query(`UPDATE events SET schedule_locked = false WHERE id = $1::uuid`, [eventId]);
  }
}

export async function writeScheduleMeta(input: {
  eventId: string;
  sourceSlug: string | null;
  timeTba: boolean;
  scheduleStatus: ScheduleStatus | null;
  endLocalTimeText: string | null;
  manual: boolean;
}): Promise<void> {
  if (!(await hasColumn("events", "schedule_processed_at"))) return;
  await getPool().query(
    `UPDATE events SET
       schedule_processed_at = now(),
       schedule_source = COALESCE($2, schedule_source),
       time_tba = CASE WHEN COALESCE(schedule_locked, false) OR $6::boolean THEN time_tba ELSE $3 END,
       schedule_status = CASE WHEN COALESCE(schedule_locked, false) OR $6::boolean THEN schedule_status ELSE $4 END,
       end_local_time_text = CASE WHEN COALESCE(schedule_locked, false) OR $6::boolean THEN end_local_time_text ELSE $5 END
     WHERE id = $1::uuid`,
    [
      input.eventId,
      input.sourceSlug,
      input.timeTba,
      input.scheduleStatus,
      input.endLocalTimeText,
      input.manual,
    ],
  );
}

export async function flagPaidScheduleChange(eventId: string, previousIso: string, nextIso: string): Promise<number> {
  if (!(await hasColumn("booking_requests", "schedule_change_note"))) return 0;
  const note = `Official event time changed after payment. The customer’s booked time was kept. Previous official start ${previousIso}. New official start ${nextIso}.`;
  const result = await getPool().query(
    `UPDATE booking_requests r
     SET schedule_change_note = $2, schedule_changed_at = now()
     WHERE r.event_id = $1::uuid
       AND EXISTS (SELECT 1 FROM payments p WHERE p.request_id = r.id AND p.status = 'paid')
       AND r.status::text NOT IN ('cancelled', 'canceled', 'refunded', 'failed', 'expired')`,
    [eventId, note],
  );
  return result.rowCount ?? 0;
}

export type ScheduleTouch = {
  eventId: string;
  venueId: string;
  movedFrom: string | null;
  movedTo: string | null;
  manual: boolean;
  timeTba: boolean;
  scheduleStatus: ScheduleStatus | null;
  sourceSlug: string | null;
  endLocalTimeText: string | null;
};

const inflight = new Map<string, Promise<void>>();

async function once(venueId: string, force: boolean): Promise<void> {
  const key = `${venueId}:${force ? "f" : "n"}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const job = (async () => {
    const match = await matchVenue(venueId);
    if (match.status === "matched" || match.status === "reused") await refreshVenueHours(venueId);
  })().finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, job);
  return job;
}

export async function processVenue(venueId: string): Promise<MatchOutcome> {
  const match = await matchVenue(venueId);
  if (match.status === "matched" || match.status === "reused") await refreshVenueHours(venueId);
  return match;
}

export async function applyScheduleTouches(touches: ScheduleTouch[]): Promise<void> {
  const venues = [...new Set(touches.map((touch) => touch.venueId).filter(Boolean))];
  for (const venueId of venues) {
    try {
      await once(venueId, false);
    } catch {
      // Keep the last good place id and hours. The next sync retries.
    }
  }
  for (const touch of touches) {
    try {
      if (touch.manual) {
        await writeScheduleMeta({ ...touch, sourceSlug: touch.sourceSlug ?? "admin", scheduleStatus: touch.scheduleStatus });
        continue;
      }
      await writeScheduleMeta(touch);
      if (touch.movedFrom && touch.movedTo) await flagPaidScheduleChange(touch.eventId, touch.movedFrom, touch.movedTo);
    } catch {
      // A schedule-column miss must not roll back the imported event.
    }
  }
}

export async function retryUnresolvedSchedules(limit = 20): Promise<{ retried: number }> {
  if (!(await placeSchemaReady())) return { retried: 0 };
  if (!googlePlacesConfigured()) return { retried: 0 };
  const pending = await getPool().query<{ id: string }>(
    `SELECT id::text
     FROM venues
     WHERE archived_at IS NULL
       AND (
         place_match_status IS NULL
         OR place_match_status IN ('unresolved', 'failed')
         OR (
           google_place_id IS NOT NULL
           AND COALESCE(hours_locked, false) = false
           AND (hours_display_expires_at IS NULL OR hours_display_expires_at < now())
         )
       )
     ORDER BY place_matched_at NULLS FIRST, name ASC
     LIMIT $1`,
    [limit],
  );
  let retried = 0;
  for (const row of pending.rows) {
    try {
      const match = await matchVenue(row.id);
      if (match.reason === "quota" || match.reason === "timeout") break;
      if (match.status === "matched" || match.status === "reused") {
        const hours = await refreshVenueHours(row.id);
        if (hours.reason === "quota" || hours.reason === "timeout") break;
      }
      retried += 1;
    } catch {
      break;
    }
  }
  return { retried };
}

export async function scheduleReport(): Promise<{
  schema: boolean;
  googleKey: boolean;
  venues: number;
  matched: number;
  ambiguous: number;
  unknownHours: number;
  eventsConfirmed: number;
  eventsTba: number;
  lastSyncAt: string | null;
  lastScheduleAt: string | null;
}> {
  const schema = await placeSchemaReady();
  const googleKey = googlePlacesConfigured();
  const empty = {
    schema,
    googleKey,
    venues: 0,
    matched: 0,
    ambiguous: 0,
    unknownHours: 0,
    eventsConfirmed: 0,
    eventsTba: 0,
    lastSyncAt: null as string | null,
    lastScheduleAt: null as string | null,
  };
  try {
    const sync = await getPool().query<{ at: Date | null }>(
      `SELECT max(finished_at) AS at FROM sync_runs WHERE status = 'success'`,
    );
    empty.lastSyncAt = sync.rows[0]?.at ? new Date(sync.rows[0].at).toISOString() : null;
    const venues = await getPool().query<{ venues: number }>(
      `SELECT count(*)::int AS venues FROM venues WHERE archived_at IS NULL`,
    );
    empty.venues = Number(venues.rows[0]?.venues ?? 0);
    if (!schema) return empty;
    const counts = await getPool().query<{
      matched: number;
      ambiguous: number;
      unknown_hours: number;
      confirmed: number;
      tba: number;
      last_schedule: Date | null;
    }>(
      `SELECT
         count(*) FILTER (WHERE v.place_match_status = 'matched')::int AS matched,
         count(*) FILTER (WHERE v.place_match_status = 'ambiguous')::int AS ambiguous,
         count(*) FILTER (
           WHERE COALESCE(v.hours_locked, false) = false
             AND (v.hours_display IS NULL OR v.hours_display = 'null'::jsonb)
             AND (v.operating_hours IS NULL OR v.operating_hours = '{}'::jsonb)
         )::int AS unknown_hours,
         count(e.id) FILTER (WHERE COALESCE(e.time_tba, false) = false AND e.local_time_text IS NOT NULL AND e.local_time_text !~* 'tba')::int AS confirmed,
         count(e.id) FILTER (WHERE COALESCE(e.time_tba, false) = true OR e.local_time_text ~* 'tba')::int AS tba,
         max(e.schedule_processed_at) AS last_schedule
       FROM venues v
       LEFT JOIN events e ON e.venue_id = v.id AND e.merged_into_id IS NULL
       WHERE v.archived_at IS NULL`,
    );
    const row = counts.rows[0];
    return {
      ...empty,
      matched: Number(row?.matched ?? 0),
      ambiguous: Number(row?.ambiguous ?? 0),
      unknownHours: Number(row?.unknown_hours ?? 0),
      eventsConfirmed: Number(row?.confirmed ?? 0),
      eventsTba: Number(row?.tba ?? 0),
      lastScheduleAt: row?.last_schedule ? new Date(row.last_schedule).toISOString() : null,
    };
  } catch {
    return empty;
  }
}

export async function readAdminSchedule(eventId: string): Promise<Record<string, unknown> | null> {
  const result = await getPool().query(
    `SELECT e.id::text, e.name, e.local_date::text AS local_date, e.local_time_text, e.starts_at, e.ends_at,
            e.admin_locked_fields, e.venue_id::text AS venue_id, e.experience_category, e.external_id,
            s.slug AS source_slug, v.name AS venue_name, v.operating_hours
     FROM events e
     JOIN venues v ON v.id = e.venue_id
     LEFT JOIN event_sources s ON s.id = e.primary_source_id
     WHERE e.id = $1::uuid`,
    [eventId],
  );
  const event = result.rows[0] as Record<string, unknown> | undefined;
  if (!event) return null;
  const venueId = String(event.venue_id);
  const book = await readHoursBook(venueId);
  const venue = await loadVenue(venueId);
  const { describeHours, adminHoursLine } = await import("@/lib/places/hours");
  const { formatInTimeZone } = await import("@/lib/events/timezone");
  const date = String(event.local_date ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  const view = describeHours({
    regular: book.regular,
    current: book.current,
    date,
    businessStatus: book.businessStatus,
  });
  const hoursSource = book.source === "google" ? "Google Maps" : venue?.hoursLocked ? "Anderson" : book.known ? "Venue" : "Unconfirmed";
  const lockedFields = Array.isArray(event.admin_locked_fields) ? (event.admin_locked_fields as string[]) : [];
  const timeLocked = lockedFields.some((field) => ["startsAt", "localDate", "localTimeText", "endsAt"].includes(field));
  const tba = /tba/i.test(String(event.local_time_text ?? ""));
  let when = "Time TBA";
  if (!tba && event.starts_at) {
    const parts = formatInTimeZone(new Date(String(event.starts_at)));
    const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(`${parts.date}T12:00:00Z`).getUTCDay()];
    when = `${weekday} ${parts.timeText}`;
  }
  const source = publicSourceName(event.source_slug ? String(event.source_slug) : null);
  const candidates = venue?.schema
    ? ((await getPool().query(`SELECT place_match_candidates FROM venues WHERE id = $1::uuid`, [venueId])).rows[0]
        ?.place_match_candidates ?? [])
    : [];
  let attention: string | null = null;
  if (await hasColumn("booking_requests", "schedule_change_note")) {
    const notes = await getPool().query<{ note: string }>(
      `SELECT schedule_change_note AS note FROM booking_requests
       WHERE event_id = $1::uuid AND schedule_change_note IS NOT NULL
       ORDER BY schedule_changed_at DESC NULLS LAST LIMIT 1`,
      [eventId],
    );
    attention = notes.rows[0]?.note ?? null;
  }
  const manual = isManualAdminListing({
    sourceSlug: event.source_slug ? String(event.source_slug) : null,
    externalId: event.external_id ? String(event.external_id) : null,
  });
  return {
    eventId,
    venueId,
    migrationReady: venue?.schema === true,
    manual,
    matchStatus: venue?.matchStatus ?? null,
    candidates: Array.isArray(candidates) ? candidates : [],
    hoursLocked: Boolean(venue?.hoursLocked),
    timeLocked,
    venueHours: `Venue hours · ${hoursSource} · ${view.label.replace(/^Usual hours · /, "")}`,
    eventTime: tba ? `Event time · ${source} · Time TBA` : `Event starts · ${source} · ${when}`,
    eventEnd: event.ends_at ? "End published" : manual ? null : "End not published",
    operatingHours: event.operating_hours ?? {},
    attention,
    googleKey: googlePlacesConfigured(),
  };
}

export { isManualAdminListing };
