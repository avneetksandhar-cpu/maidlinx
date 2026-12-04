import type { AuthUser } from "@/lib/auth/types";
import { withUserContext } from "@/lib/db";
import { writeAudit } from "@/lib/marketplace/audit";
import { lockFieldsFromAdminEdit } from "@/lib/events/merge";
import { ticketmasterApiKey } from "@/lib/events/auth";
import { loadDiscoveryOpsMetrics } from "@/lib/events/ops-metrics";
import { auditEventPhoto } from "@/lib/events/photos";
import { pricingStatusFromCents } from "@/lib/events/sync-policy";
import type { AutomatedEventField } from "@/lib/events/types";
import { occupyingStatuses } from "@/lib/catalog/guest-list";
import { occupiedSeatsSql } from "@/lib/catalog/party-size";
import { isPriceType, type PriceType } from "@/lib/catalog/pricing";
import { loadBookingAlerts } from "@/lib/events/door";
import { anchorEasternDate, shiftScheduleDays, uniqueBookingAlerts } from "@/lib/events/phone-desk";
import { readSchedule } from "@/lib/events/availability";
import { addCalendarDays } from "@/lib/events/timezone";
import {
  NIGHTCLUB_DEFAULT_CAPACITY,
  capacityError,
  duplicateExternalId,
  maxGuestsError,
  remainingSeats,
} from "@/lib/events/phase2";
import { parseLocalTime } from "@/lib/marketplace/event-import";

export const BOOKINGS_PAUSED = "BOOKINGS_PAUSED";

const EXPERIENCE_CATEGORIES = new Set(["nightclub", "dinner", "yacht", "pool_party"]);

export async function listOperatorEvents(user: AuthUser) {
  return withUserContext(user, async (client) => {
    const events = await client.query(
      `SELECT e.*, v.name AS venue_name, s.slug AS source_slug, s.name AS source_name,
         COALESCE((
           SELECT SUM(${occupiedSeatsSql("e.experience_category", "r.group_size")})::int FROM booking_requests r
           WHERE r.event_id = e.id
             AND COALESCE(r.is_test_fixture, false) = false
             AND r.status::text = ANY($1::text[])
         ), 0)::int AS sold_seats,
         COALESCE((
           SELECT SUM(${occupiedSeatsSql("x.experience_category", "r.group_size")})::int FROM booking_requests r
           JOIN events x ON x.id = r.event_id
           WHERE COALESCE(r.is_test_fixture, false) = false
             AND r.status::text = ANY($1::text[])
             AND x.venue_id = e.venue_id
             AND (x.starts_at AT TIME ZONE 'America/New_York')::date
                 = (e.starts_at AT TIME ZONE 'America/New_York')::date
         ), 0)::int AS venue_night_sold,
         COALESCE(e.capacity, CASE WHEN e.experience_category = 'nightclub' THEN ${NIGHTCLUB_DEFAULT_CAPACITY} ELSE NULL END) AS effective_capacity,
         (SELECT count(*)::int FROM event_source_records r WHERE r.event_id = e.id) AS source_count,
         EXISTS (
           SELECT 1 FROM events d
           WHERE d.id <> e.id AND d.merge_key = e.merge_key AND d.merged_into_id IS NULL
         ) AS duplicate_warning,
         EXISTS (
           SELECT 1 FROM wingman_event_offers o WHERE o.event_id = e.id AND o.bookable = true
         ) AS has_bookable_offer
       FROM events e
       JOIN venues v ON v.id = e.venue_id
       LEFT JOIN event_sources s ON s.id = e.primary_source_id
       WHERE e.merged_into_id IS NULL
       ORDER BY e.local_date ASC, e.name ASC`,
      [[...occupyingStatuses()]],
    );
    const runs = await client.query(
      `SELECT r.*, s.slug AS source_slug, s.name AS source_name
       FROM sync_runs r
       LEFT JOIN event_sources s ON s.id = r.source_id
       ORDER BY r.started_at DESC
       LIMIT 40`,
    );
    const alerts = await client.query(
      `SELECT * FROM admin_alerts WHERE acknowledged_at IS NULL ORDER BY created_at DESC LIMIT 20`,
    );
    const sources = await client.query(`SELECT * FROM event_sources ORDER BY slug`);
    const health = await client.query(
      `SELECT
         s.id,
         s.slug,
         s.name,
         s.enabled,
         s.requires_api_key,
         s.last_synced_at,
         s.last_success_at,
         s.last_error,
         s.consecutive_failures,
         last_ok.finished_at AS last_success_finished_at,
         last_ok.fetched_count,
         last_ok.created_count,
         last_ok.updated_count,
         last_ok.upserted_count,
         last_ok.rejected_count,
         last_ok.failed_image_count,
         last_ok.merged_count,
         last_ok.stale_count,
         last_ok.cancelled_count,
         last_ok.error_message AS last_success_error,
         last_fail.error_message AS last_failed_error,
         last_fail.finished_at AS last_failed_at,
         (
           SELECT count(*)::int FROM events e
           WHERE e.primary_source_id = s.id AND e.merged_into_id IS NULL
         ) AS current_listings,
         (
           SELECT count(*)::int FROM events e
           WHERE e.primary_source_id = s.id AND e.merged_into_id IS NULL
             AND EXISTS (
               SELECT 1 FROM events d
               WHERE d.id <> e.id AND d.merge_key = e.merge_key AND d.merged_into_id IS NULL
             )
         ) AS duplicate_warnings
       FROM event_sources s
       LEFT JOIN LATERAL (
         SELECT * FROM sync_runs r
         WHERE r.source_id = s.id AND r.status = 'success'
         ORDER BY r.started_at DESC
         LIMIT 1
       ) last_ok ON true
       LEFT JOIN LATERAL (
         SELECT * FROM sync_runs r
         WHERE r.source_id = s.id AND r.status = 'failed'
         ORDER BY r.started_at DESC
         LIMIT 1
       ) last_fail ON true
       ORDER BY s.slug`,
    );
    const metrics = await loadDiscoveryOpsMetrics(client);
    const bookingAlerts = await loadBookingAlerts(client);
    const alertsByEvent = new Map<string, typeof bookingAlerts>();
    for (const alert of bookingAlerts) {
      const list = alertsByEvent.get(alert.eventId) ?? [];
      list.push(alert);
      alertsByEvent.set(alert.eventId, list);
    }
    const enrichedEvents = events.rows.map((row) => {
      const record = row as Record<string, unknown>;
      const photo = auditEventPhoto({
        id: String(record.id),
        name: String(record.name ?? ""),
        image_url: record.image_url ? String(record.image_url) : null,
        image_usage_verified: Boolean(record.image_usage_verified),
        image_attribution: record.image_attribution ? String(record.image_attribution) : null,
      });
      const priceCents =
        record.experience_price_cents == null ? null : Number(record.experience_price_cents);
      const effectiveCap =
        record.effective_capacity == null ? null : Number(record.effective_capacity);
      // Explicit capacity is event-scoped; nightclub fallback is the shared venue-night guest list.
      const seatsUsed =
        record.capacity == null && record.experience_category === "nightclub"
          ? Number(record.venue_night_sold ?? 0)
          : Number(record.sold_seats ?? 0);
      const remaining = remainingSeats(effectiveCap, seatsUsed);
      return {
        ...record,
        sold_seats: Number(record.sold_seats ?? 0),
        remaining_seats: remaining,
        sold_out: remaining != null && remaining <= 0,
        archived: record.hidden_at != null,
        photo_flag: photo.flag,
        pricing_status: pricingStatusFromCents(priceCents),
        fulfillment_flag: record.has_bookable_offer
          ? null
          : priceCents != null && priceCents >= 1
            ? "Fulfillment review"
            : null,
        booking_alerts: uniqueBookingAlerts(alertsByEvent.get(String(record.id)) ?? []),
      };
    });
    return {
      events: enrichedEvents,
      syncRuns: runs.rows,
      alerts: alerts.rows,
      sources: sources.rows,
      sourceHealth: health.rows,
      metrics,
      ticketmasterConfigured: Boolean(ticketmasterApiKey()),
      ticketmasterBlocker: ticketmasterApiKey()
        ? null
        : "TICKETMASTER_API_KEY is missing. Ticketmaster Discovery is not running. This is not a successful Ticketmaster sync.",
    };
  });
}

export async function updateOperatorEvent(
  user: AuthUser,
  input: {
    eventId: string;
    name?: string;
    officialSourceUrl?: string;
    neighborhood?: string;
    atmosphere?: string;
    dressCode?: string;
    estimatedSpendText?: string;
    ageRequirement?: string;
    musicGenre?: string;
    internalNotes?: string;
    discoveryStatus?: string;
    importStatus?: "pending" | "approved" | "rejected";
    category?: string;
    experienceCategory?: "nightclub" | "dinner" | "yacht" | "pool_party" | null;
    experiencePriceCents?: number | null;
    experienceCurrency?: string;
    cancel?: boolean;
    cancelReason?: string;
    /** Phase 2 (Andy PDF §3). `null` clears the stored value; `undefined` leaves it alone. */
    description?: string | null;
    /** YYYY-MM-DD. Only allowed while no open bookings exist. */
    localDate?: string;
    /** Start time of day, "7:00 PM" or "19:00" (Eastern). Only allowed while no open bookings exist. */
    startTime?: string;
    /** ISO timestamp, or null to clear. */
    endsAt?: string | null;
    /** End time of day on the event date (Eastern). Rolls to the next day when before the start. */
    endTime?: string | null;
    capacity?: number | null;
    bookingCutoffAt?: string | null;
    priceType?: PriceType | null;
    maxGuests?: number | null;
    includedCopy?: string | null;
    extrasCopy?: string | null;
    /** Only allowed while no open bookings exist. */
    venueId?: string;
  },
) {
  return withUserContext(user, async (client) => {
    const current = await client.query<{
      admin_locked_fields: string[];
      starts_at: string | null;
      local_date: string | null;
    }>(
      "SELECT admin_locked_fields, starts_at, to_char(local_date, 'YYYY-MM-DD') AS local_date FROM events WHERE id = $1",
      [input.eventId],
    );
    if (!current.rows[0]) throw new Error("Event not found.");
    const phase2 = await prepareEventPhase2Update(client, input, current.rows[0]);
    if (
      input.experiencePriceCents !== undefined &&
      input.experiencePriceCents !== null &&
      (!Number.isInteger(input.experiencePriceCents) || input.experiencePriceCents < 1)
    ) {
      throw new Error("Experience price must be a positive amount in cents.");
    }
    if (input.experienceCurrency != null) {
      const cur = String(input.experienceCurrency).trim().toLowerCase();
      if (!/^[a-z]{3}$/.test(cur)) throw new Error("Currency must be a 3-letter ISO code.");
    }
    if (
      input.experienceCategory !== undefined &&
      input.experienceCategory !== null &&
      !EXPERIENCE_CATEGORIES.has(input.experienceCategory)
    ) {
      throw new Error("Experience category must be nightclub, dinner, yacht, or pool party.");
    }
    const edited: AutomatedEventField[] = [];
    if (input.name) edited.push("name");
    if (input.officialSourceUrl) edited.push("officialSourceUrl");
    if (input.neighborhood) edited.push("neighborhood");
    if (input.ageRequirement) edited.push("ageRequirement");
    if (input.musicGenre) edited.push("musicGenre");
    if (input.category) edited.push("category");
    const locked = lockFieldsFromAdminEdit(current.rows[0].admin_locked_fields ?? [], edited);
    await client.query(
      `UPDATE events SET
         name = COALESCE($2, name),
         official_source_url = COALESCE($3, official_source_url),
         neighborhood = COALESCE($4, neighborhood),
         atmosphere = COALESCE($5, atmosphere),
         dress_code = COALESCE($6, dress_code),
         estimated_spend_text = COALESCE($7, estimated_spend_text),
         age_requirement = COALESCE($8, age_requirement),
         music_genre = COALESCE($9, music_genre),
         internal_notes = COALESCE($10, internal_notes),
         discovery_status = COALESCE($11::event_discovery_status, discovery_status),
         import_status = COALESCE($12::event_import_status, import_status),
         booking_status = CASE WHEN $13 THEN 'CANCELLED'::event_booking_status ELSE booking_status END,
         cancelled_at = CASE WHEN $13 THEN now() ELSE cancelled_at END,
         cancelled_reason = CASE WHEN $13 THEN $14 ELSE cancelled_reason END,
         admin_locked_fields = $15::jsonb,
         category = COALESCE($16, category),
         experience_category = CASE
           WHEN $17::boolean THEN $18::text
           ELSE experience_category
         END,
         experience_price_cents = CASE
           WHEN $19::boolean THEN $20
           ELSE experience_price_cents
         END,
         experience_currency = COALESCE($21, experience_currency),
         source_verified_at = now(),
         updated_at = now()
       WHERE id = $1`,
      [
        input.eventId,
        input.name ?? null,
        input.officialSourceUrl ?? null,
        input.neighborhood ?? null,
        input.atmosphere ?? null,
        input.dressCode ?? null,
        input.estimatedSpendText ?? null,
        input.ageRequirement ?? null,
        input.musicGenre ?? null,
        input.internalNotes ?? null,
        input.discoveryStatus ?? null,
        input.importStatus ?? null,
        Boolean(input.cancel),
        input.cancelReason ?? null,
        JSON.stringify(locked),
        input.category ?? null,
        input.experienceCategory !== undefined,
        input.experienceCategory ?? null,
        input.experiencePriceCents !== undefined,
        input.experiencePriceCents ?? null,
        input.experienceCurrency ? String(input.experienceCurrency).trim().toLowerCase() : null,
      ],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: input.eventId,
      action: input.cancel ? "cancel" : "admin_edit",
      payload: { locked },
    });
    if (phase2) {
      await client.query(phase2.sql, phase2.params);
      await writeAudit(client, {
        actorId: user.id,
        entityType: "event",
        entityId: input.eventId,
        action: "admin_edit_phase2",
        payload: { fields: phase2.fields },
      });
    }
  });
}

type SqlClient = {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
};

/** Open (occupying) bookings on one event. Test fixtures never block. */
export async function openBookingsForEvent(
  client: SqlClient,
  eventId: string,
): Promise<{ bookings: number; seats: number }> {
  const result = await client.query<{ bookings: number; seats: number }>(
    `SELECT count(*)::int AS bookings,
            COALESCE(SUM(${occupiedSeatsSql("e.experience_category", "r.group_size")}), 0)::int AS seats
     FROM booking_requests r
     JOIN events e ON e.id = r.event_id
     WHERE r.event_id = $1
       AND COALESCE(r.is_test_fixture, false) = false
       AND r.status::text = ANY($2::text[])`,
    [eventId, [...occupyingStatuses()]],
  );
  return {
    bookings: Number(result.rows[0]?.bookings ?? 0),
    seats: Number(result.rows[0]?.seats ?? 0),
  };
}

function cleanText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const clean = String(value).trim();
  return clean ? clean : null;
}

function time24(raw: string): string {
  const parsed = parseLocalTime(raw);
  return `${String(parsed.hour).padStart(2, "0")}:${String(parsed.minute).padStart(2, "0")}`;
}

/**
 * Validates and builds the Phase 2 UPDATE (capacity, cutoff, price type, copy, date/time, venue).
 * Returns null when no Phase 2 field was supplied. Date/time/venue changes are blocked while
 * open bookings exist because those bookings snapshot the original night.
 */
async function prepareEventPhase2Update(
  client: SqlClient,
  input: {
    eventId: string;
    description?: string | null;
    localDate?: string;
    startTime?: string;
    endsAt?: string | null;
    endTime?: string | null;
    capacity?: number | null;
    bookingCutoffAt?: string | null;
    priceType?: PriceType | null;
    maxGuests?: number | null;
    includedCopy?: string | null;
    extrasCopy?: string | null;
    venueId?: string;
  },
  current: { starts_at: string | null; local_date: string | null },
): Promise<{ sql: string; params: unknown[]; fields: string[] } | null> {
  const sets: string[] = [];
  const params: unknown[] = [input.eventId];
  const fields: string[] = [];
  const add = (column: string, value: unknown, cast = "") => {
    params.push(value);
    sets.push(`${column} = $${params.length}${cast}`);
    fields.push(column);
  };

  if (input.description !== undefined) add("description", cleanText(input.description));
  if (input.includedCopy !== undefined) add("included_copy", cleanText(input.includedCopy));
  if (input.extrasCopy !== undefined) add("extras_copy", cleanText(input.extrasCopy));

  if (input.priceType !== undefined) {
    if (input.priceType !== null && !isPriceType(input.priceType)) {
      throw new Error("Price type must be per_person or per_booking.");
    }
    add("price_type", input.priceType);
  }
  if (input.maxGuests !== undefined) {
    const err = maxGuestsError(input.maxGuests);
    if (err) throw new Error(err);
    add("max_guests", input.maxGuests);
  }
  if (input.capacity !== undefined) {
    const err = capacityError(input.capacity);
    if (err) throw new Error(err);
    if (input.capacity != null) {
      const open = await openBookingsForEvent(client, input.eventId);
      if (input.capacity < open.seats) {
        throw new Error(
          `Capacity cannot be lower than the ${open.seats} seats already booked. Cancel or resolve bookings first.`,
        );
      }
    }
    add("capacity", input.capacity);
  }

  const wantsSchedule =
    input.localDate !== undefined ||
    input.startTime !== undefined ||
    input.endsAt !== undefined ||
    input.endTime !== undefined;
  const wantsVenue = input.venueId !== undefined;
  let newStartIso: string | null = null;
  if (wantsSchedule || wantsVenue) {
    const touchesNight =
      wantsVenue || input.localDate !== undefined || input.startTime !== undefined;
    if (touchesNight) {
      const open = await openBookingsForEvent(client, input.eventId);
      if (open.bookings > 0) {
        throw new Error(
          `This listing has ${open.bookings} open ${open.bookings === 1 ? "booking" : "bookings"}. Resolve them before changing the date, start time, or venue.`,
        );
      }
    }
  }
  if (wantsVenue) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(input.venueId))) {
      throw new Error("Choose a valid venue.");
    }
    const venue = await client.query<{ id: string; archived: boolean }>(
      "SELECT id, (archived_at IS NOT NULL) AS archived FROM venues WHERE id = $1",
      [input.venueId],
    );
    if (!venue.rows[0]) throw new Error("Venue not found.");
    if (venue.rows[0].archived) throw new Error("That venue is archived. Pick an active venue.");
    add("venue_id", input.venueId);
  }
  if (input.localDate !== undefined || input.startTime !== undefined) {
    const date = input.localDate ?? current.local_date;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must be YYYY-MM-DD.");
    let timeText = input.startTime;
    if (timeText === undefined) {
      const existing = await client.query<{ t: string }>(
        "SELECT to_char(starts_at AT TIME ZONE 'America/New_York', 'HH24:MI') AS t FROM events WHERE id = $1",
        [input.eventId],
      );
      timeText = existing.rows[0]?.t ?? "23:00";
    }
    const parsed = parseLocalTime(timeText);
    if (parsed.hour > 23 || parsed.minute > 59) throw new Error("Start time is not valid.");
    const t24 = time24(timeText);
    const start = await client.query<{ iso: string }>(
      `SELECT (($1::date + $2::time)::timestamp AT TIME ZONE 'America/New_York')::text AS iso`,
      [date, t24],
    );
    newStartIso = start.rows[0]?.iso ?? null;
    if (!newStartIso) throw new Error("Could not compute the start time.");
    add("starts_at", newStartIso, "::timestamptz");
    add("local_date", date, "::date");
    add("local_time_text", parsed.text);
  }
  if (input.endsAt !== undefined || input.endTime !== undefined) {
    if (input.endsAt === null || (input.endsAt === undefined && input.endTime === null)) {
      add("ends_at", null);
    } else if (input.endsAt) {
      if (Number.isNaN(new Date(input.endsAt).getTime())) throw new Error("End time is not valid.");
      add("ends_at", input.endsAt, "::timestamptz");
    } else if (input.endTime) {
      const date = input.localDate ?? current.local_date;
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Set the date before the end time.");
      const t24 = time24(input.endTime);
      const startRef = newStartIso ?? current.starts_at;
      const end = await client.query<{ iso: string }>(
        `SELECT (
           CASE WHEN (($1::date + $2::time)::timestamp AT TIME ZONE 'America/New_York') <= $3::timestamptz
                THEN (($1::date + 1 + $2::time)::timestamp AT TIME ZONE 'America/New_York')
                ELSE (($1::date + $2::time)::timestamp AT TIME ZONE 'America/New_York')
           END
         )::text AS iso`,
        [date, t24, startRef ?? `${date}T00:00:00Z`],
      );
      add("ends_at", end.rows[0]?.iso ?? null, "::timestamptz");
    }
  }
  if (input.bookingCutoffAt !== undefined) {
    if (input.bookingCutoffAt === null || input.bookingCutoffAt === "") {
      add("booking_cutoff_at", null);
    } else {
      const cutoff = new Date(input.bookingCutoffAt);
      if (Number.isNaN(cutoff.getTime())) throw new Error("Booking cutoff is not valid.");
      const startRef = newStartIso ?? current.starts_at;
      if (startRef && cutoff.getTime() > new Date(startRef).getTime()) {
        throw new Error("Booking cutoff must be at or before the start time.");
      }
      add("booking_cutoff_at", cutoff.toISOString(), "::timestamptz");
    }
  }
  if (sets.length === 0) return null;
  return {
    sql: `UPDATE events SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`,
    params,
    fields,
  };
}

export async function mergeOperatorEvents(user: AuthUser, keepId: string, dropId: string) {
  if (keepId === dropId) throw new Error("Choose two different events.");
  return withUserContext(user, async (client) => {
    await client.query(
      `UPDATE event_source_records SET event_id = $1, updated_at = now() WHERE event_id = $2`,
      [keepId, dropId],
    );
    await client.query(
      `UPDATE events SET merged_into_id = $1, hidden_at = now(), updated_at = now() WHERE id = $2`,
      [keepId, dropId],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: keepId,
      action: "merge",
      payload: { dropped: dropId },
    });
  });
}

export async function unmergeOperatorEvent(
  user: AuthUser,
  eventId: string,
  sourceSlug: string,
  externalId: string,
) {
  return withUserContext(user, async (client) => {
    const source = await client.query<{ id: string }>(
      "SELECT id FROM event_sources WHERE slug = $1",
      [sourceSlug],
    );
    if (!source.rows[0]) throw new Error("Unknown source.");
    const record = await client.query<{ id: string }>(
      `SELECT id FROM event_source_records WHERE source_id = $1 AND external_id = $2 AND event_id = $3`,
      [source.rows[0].id, externalId, eventId],
    );
    if (!record.rows[0]) throw new Error("Source record not found on this event.");
    const original = await client.query("SELECT * FROM events WHERE id = $1", [eventId]);
    const row = original.rows[0] as Record<string, unknown>;
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO events (
         external_id, name, venue_id, starts_at, local_date, local_time_text, timezone, area,
         neighborhood, category, age_requirement, official_source_url, source_verified_at,
         discovery_status, booking_status, import_status, available_services, wingman_coverage,
         booking_status_note, primary_source_id, merge_key
       )
       SELECT $1, name, venue_id, starts_at, local_date, local_time_text, timezone, area,
              neighborhood, category, age_requirement, official_source_url, now(),
              discovery_status, booking_status, import_status, available_services, wingman_coverage,
              booking_status_note, $2, merge_key || '-unmerged'
       FROM events WHERE id = $3
       RETURNING id`,
      [`${sourceSlug}-${externalId}-u`.slice(0, 80), source.rows[0].id, eventId],
    );
    await client.query(
      `UPDATE event_source_records SET event_id = $1, updated_at = now() WHERE id = $2`,
      [inserted.rows[0].id, record.rows[0].id],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: inserted.rows[0].id,
      action: "unmerge",
      payload: { from: eventId, sourceSlug, externalId, originalName: row.name },
    });
    return inserted.rows[0].id;
  });
}

/** Approve import only — never publishes to customer discovery. */
export function importStatusForApproveAction(): "approved" {
  return "approved";
}

/** Draft/manual listings become discovery-ready only via Publish. */
export function discoveryStatusForPublishAction(
  current: string,
): "discovery_ready" | null {
  if (current === "cancelled" || current === "expired") return null;
  if (current === "bookable") return null;
  return "discovery_ready";
}

/** Publish a draft listing to discovery. Does not create a bookable offer. */
export async function publishOperatorEvent(user: AuthUser, eventId: string) {
  return withUserContext(user, async (client) => {
    const current = await client.query<{
      discovery_status: string;
      import_status: string;
      experience_category: string | null;
      experience_price_cents: number | null;
      hidden_at: string | null;
    }>(
      `SELECT discovery_status::text, import_status::text, experience_category,
              experience_price_cents, hidden_at
       FROM events WHERE id = $1`,
      [eventId],
    );
    const row = current.rows[0];
    if (!row) throw new Error("Event not found.");
    if (row.hidden_at) throw new Error("This event is deleted. It cannot be published.");
    if (row.discovery_status === "bookable") return;
    const next = discoveryStatusForPublishAction(row.discovery_status);
    if (!next) {
      throw new Error("Cancelled or expired listings cannot be published.");
    }
    if (row.import_status !== "approved") {
      throw new Error("Approve the import first. Approve does not publish; Publish does.");
    }
    if (row.experience_category === "pool_party") {
      const cents = row.experience_price_cents == null ? null : Number(row.experience_price_cents);
      if (!Number.isInteger(cents) || cents == null || cents < 1) {
        throw new Error("Set a price for this Pool Party before publishing. Pool Party has no standard fare.");
      }
    }
    await client.query(
      `UPDATE events SET
         discovery_status = 'discovery_ready'::event_discovery_status,
         booking_status = CASE
           WHEN booking_status = 'CANCELLED'::event_booking_status THEN booking_status
           ELSE 'DISCOVERY_ONLY'::event_booking_status
         END,
         updated_at = now()
       WHERE id = $1`,
      [eventId],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: "publish",
      toState: "discovery_ready",
      payload: { bookable: false },
    });
  });
}

/** Soft-remove from Discover and ops lists (archive). Prefer over hard delete. */
export async function archiveOperatorEvent(user: AuthUser, eventId: string) {
  return withUserContext(user, async (client) => {
    const current = await client.query<{ id: string }>(
      "SELECT id FROM events WHERE id = $1",
      [eventId],
    );
    if (!current.rows[0]) throw new Error("Event not found.");
    const open = await openBookingsForEvent(client, eventId);
    if (open.bookings > 0) {
      throw new Error(
        `Cannot archive: ${open.bookings} open ${open.bookings === 1 ? "booking" : "bookings"} (${open.seats} ${open.seats === 1 ? "seat" : "seats"}) are paid or awaiting payment. Cancel or refund them first, then archive.`,
      );
    }
    await client.query(
      `UPDATE events SET
         discovery_status = 'draft'::event_discovery_status,
         hidden_at = COALESCE(hidden_at, now()),
         updated_at = now()
       WHERE id = $1`,
      [eventId],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: "archive",
      toState: "hidden",
    });
  });
}

/** Soft-hide. Booking and payment rows stay. */
export async function deleteOperatorEvent(user: AuthUser, eventId: string) {
  return withUserContext(user, async (client) => {
    const current = await client.query<{ id: string }>("SELECT id FROM events WHERE id = $1::uuid", [eventId]);
    if (!current.rows[0]) throw new Error("Event not found.");
    await client.query(
      `UPDATE events SET
         discovery_status = 'draft'::event_discovery_status,
         hidden_at = now(),
         updated_at = now()
       WHERE id = $1::uuid`,
      [eventId],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: "delete",
      toState: "hidden",
    });
  });
}

export async function pauseOperatorEvent(user: AuthUser, eventId: string) {
  return withUserContext(user, async (client) => {
    const result = await client.query<{ booking_status_note: string | null }>(
      "SELECT booking_status_note FROM events WHERE id = $1::uuid",
      [eventId],
    );
    if (!result.rows[0]) throw new Error("Event not found.");
    const note = String(result.rows[0].booking_status_note ?? "");
    if (note.startsWith(BOOKINGS_PAUSED)) return;
    const next = note ? `${BOOKINGS_PAUSED}|${note}` : BOOKINGS_PAUSED;
    await client.query(
      "UPDATE events SET booking_status_note = $2::text, updated_at = now() WHERE id = $1::uuid",
      [eventId, next],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: "pause_bookings",
    });
  });
}

export async function resumeOperatorEvent(user: AuthUser, eventId: string) {
  return withUserContext(user, async (client) => {
    const result = await client.query<{ booking_status_note: string | null }>(
      "SELECT booking_status_note FROM events WHERE id = $1::uuid",
      [eventId],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Event not found.");
    const note = String(row.booking_status_note ?? "");
    if (!note.startsWith(BOOKINGS_PAUSED)) throw new Error("This event is not paused.");
    const restored = note.startsWith(`${BOOKINGS_PAUSED}|`) ? note.slice(BOOKINGS_PAUSED.length + 1) : null;
    await client.query(
      "UPDATE events SET booking_status_note = $2::text, updated_at = now() WHERE id = $1::uuid",
      [eventId, restored],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: "resume_bookings",
    });
  });
}

/**
 * Clone an event as a new unpublished draft. Copies venue, photo, category, price, and schedule.
 * Never copies booking or payment rows. `shiftDays` moves every Eastern calendar date forward
 * that many days (next week is 7) and leaves the copy unpublished.
 */
export async function duplicateOperatorEvent(
  user: AuthUser,
  eventId: string,
  opts: { localDate?: string; shiftDays?: number } = {},
): Promise<{ id: string; externalId: string }> {
  const requestedDate = opts.localDate?.trim() || null;
  if (requestedDate && !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
    throw new Error("Date must be YYYY-MM-DD.");
  }
  const shiftDays = opts.shiftDays ?? 0;
  if (!Number.isInteger(shiftDays) || shiftDays < 0 || shiftDays > 370) {
    throw new Error("Shift must be a whole number of days.");
  }
  return withUserContext(user, async (client) => {
    const source = await client.query<{
      external_id: string;
      starts_at: Date | string | null;
      local_date: string | Date | null;
      availability: unknown;
    }>(
      `SELECT external_id, starts_at, local_date::text AS local_date, availability
       FROM events WHERE id = $1`,
      [eventId],
    );
    const row = source.rows[0];
    if (!row) throw new Error("Event not found.");
    const schedule = readSchedule(row.availability);
    let localDate = requestedDate;
    let availability = schedule;
    const clearPause = shiftDays > 0;
    if (shiftDays > 0) {
      const anchor = anchorEasternDate({
        startsAt: row.starts_at,
        localDate: row.local_date,
        schedule,
      });
      if (!anchor) throw new Error("This event has no date to move forward.");
      localDate = addCalendarDays(anchor, shiftDays);
      availability = shiftScheduleDays(schedule, shiftDays);
    }
    const ts = Date.now();
    const externalId = duplicateExternalId(row.external_id, ts);
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO events (
         external_id, name, venue_id, starts_at, ends_at, local_date, local_time_text, timezone,
         area, neighborhood, category, event_type, age_requirement, official_source_url,
         source_verified_at, discovery_status, booking_status, import_status,
         available_services, wingman_coverage, booking_status_note, internal_notes,
         primary_source_id, merge_key, description, music_genre, atmosphere, dress_code,
         estimated_spend_text, price_text, price_min_cents, image_url, image_usage_verified,
         image_attribution, experience_category, experience_price_cents, experience_currency,
         capacity, booking_cutoff_at, price_type, max_guests, included_copy, extras_copy,
         availability, is_test_fixture,
         hidden_at, last_seen_at, last_synced_at
       )
       SELECT
         $2, e.name, e.venue_id, n.new_start,
         CASE WHEN e.ends_at IS NULL OR n.new_start IS NULL OR e.starts_at IS NULL THEN e.ends_at
              ELSE e.ends_at + (n.new_start - e.starts_at) END,
         CASE WHEN $3::date IS NULL THEN e.local_date ELSE $3::date END,
         e.local_time_text, e.timezone,
         e.area, e.neighborhood, e.category, e.event_type, e.age_requirement, e.official_source_url,
         now(), 'draft'::event_discovery_status, 'DISCOVERY_ONLY'::event_booking_status,
         CASE WHEN e.import_status::text = 'approved' THEN 'approved' ELSE 'pending' END::event_import_status,
         e.available_services, e.wingman_coverage,
         CASE WHEN $6::boolean THEN '' ELSE e.booking_status_note END,
         e.internal_notes,
         (SELECT id FROM event_sources WHERE slug = 'admin' LIMIT 1),
         COALESCE(e.merge_key, '') || '-dup-' || $4::text,
         e.description, e.music_genre, e.atmosphere, e.dress_code,
         e.estimated_spend_text, e.price_text, e.price_min_cents, e.image_url, e.image_usage_verified,
         e.image_attribution, e.experience_category, e.experience_price_cents, e.experience_currency,
         e.capacity,
         CASE WHEN e.booking_cutoff_at IS NULL OR n.new_start IS NULL OR e.starts_at IS NULL THEN e.booking_cutoff_at
              ELSE e.booking_cutoff_at + (n.new_start - e.starts_at) END,
         e.price_type, e.max_guests, e.included_copy, e.extras_copy,
         $5::jsonb, COALESCE(e.is_test_fixture, false),
         NULL, now(), now()
       FROM events e
       CROSS JOIN LATERAL (
         SELECT CASE
           WHEN $3::date IS NULL THEN e.starts_at
           WHEN e.starts_at IS NULL THEN NULL
           ELSE (($3::date + (e.starts_at AT TIME ZONE 'America/New_York')::time)::timestamp
                 AT TIME ZONE 'America/New_York')
         END AS new_start
       ) n
       WHERE e.id = $1
       RETURNING id`,
      [eventId, externalId, localDate, String(ts), availability ? JSON.stringify(availability) : null, clearPause],
    );
    const newId = inserted.rows[0]?.id;
    if (!newId) throw new Error("Could not duplicate the event.");
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: newId,
      action: shiftDays > 0 ? "duplicate_next_week" : "duplicate",
      toState: "draft",
      payload: { from: eventId, externalId, localDate, shiftDays, published: false, bookingsCopied: 0 },
    });
    return { id: newId, externalId };
  });
}

/** Admin sets / replaces a verified event photo URL (upload or optional URL paste). */
export async function setOperatorEventPhoto(
  user: AuthUser,
  eventId: string,
  photoUrl: string | null,
  seq: string | null = null,
  force = false,
): Promise<{ applied: boolean }> {
  return withUserContext(user, async (client) => {
    const current = await client.query<{ id: string }>(
      "SELECT id FROM events WHERE id = $1",
      [eventId],
    );
    if (!current.rows[0]) throw new Error("Event not found.");
    const url = photoUrl?.trim() || null;
    if (url && !/^https?:\/\//i.test(url) && !url.startsWith("/photos/")) {
      throw new Error("Photo URL must be http(s) or a /photos/ path.");
    }
    const generation = seq && /^[0-9]{10,16}$/.test(seq) ? seq : null;
    const updated = await client.query(
      `UPDATE events SET
         image_url = $2::text,
         image_usage_verified = $3::boolean,
         image_attribution = CASE WHEN $2::text IS NULL THEN NULL ELSE 'admin upload' END,
         image_review_required = CASE WHEN $2::text IS NULL THEN image_review_required ELSE false END,
         admin_locked_fields = CASE
           WHEN $2::text IS NULL THEN COALESCE(admin_locked_fields, '[]'::jsonb)
           ELSE (
             SELECT jsonb_agg(DISTINCT value)
             FROM jsonb_array_elements_text(
               COALESCE(admin_locked_fields, '[]'::jsonb) || '["imageUrl","imageAttribution"]'::jsonb
             ) AS value
           )
         END,
         updated_at = now()
       WHERE id = $1
         AND (
           $5::boolean
           OR $2::text IS NULL
           OR ($4::bigint IS NULL AND substring(COALESCE(image_url, '') from '/([0-9]{10,16})\\.') IS NULL)
           OR (
             $4::bigint IS NOT NULL
             AND (
               substring(COALESCE(image_url, '') from '/([0-9]{10,16})\\.') IS NULL
               OR substring(image_url from '/([0-9]{10,16})\\.')::bigint <= $4::bigint
             )
           )
         )`,
      [eventId, url, Boolean(url), generation, force],
    );
    if ((updated.rowCount ?? 0) === 0 && generation) return { applied: false };
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: url ? "photo_set" : "photo_cleared",
    });
    return { applied: true };
  });
}

/** Unpublish back to draft. Keeps import approval. Does not touch offers. */
export async function unpublishOperatorEvent(user: AuthUser, eventId: string) {
  return withUserContext(user, async (client) => {
    const current = await client.query<{ discovery_status: string }>(
      "SELECT discovery_status::text FROM events WHERE id = $1",
      [eventId],
    );
    const status = current.rows[0]?.discovery_status;
    if (!status) throw new Error("Event not found.");
    if (status === "draft") return;
    if (status === "cancelled" || status === "expired") {
      throw new Error("Cancelled or expired listings cannot be unpublished.");
    }
    await client.query(
      `UPDATE events SET discovery_status = 'draft'::event_discovery_status, updated_at = now() WHERE id = $1`,
      [eventId],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: "unpublish",
      toState: "draft",
    });
  });
}

export async function reportEvent(eventId: string, message: string, email?: string) {
  const { getSql } = await import("@/lib/neon");
  const sql = getSql();
  await sql`
    INSERT INTO event_reports (event_id, message, email)
    VALUES (${eventId}, ${message.slice(0, 1000)}, ${email?.trim() || null})
  `;
  await sql`UPDATE events SET report_count = report_count + 1, updated_at = now() WHERE id = ${eventId}`;
}
