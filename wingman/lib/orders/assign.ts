import type { PoolClient } from "pg";
import { writeAudit } from "@/lib/marketplace/audit";
import { OUTSIDE_PAYMENT_ACTION } from "@/lib/bookings/admin";
import { canAssignWingman, withinAvailability } from "@/lib/bookings/guard";
import { OWNER_OPERATED_WINGMAN_ID, ownerExemptionAllowed } from "@/lib/bookings/owner-exemption";
import { miamiCalendarDate, weekdayInZone } from "@/lib/events/timezone";
import { getSql } from "@/lib/neon";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";

/** Advisory lock namespace for real inventory capacity mutations. */
export const REAL_CAPACITY_LOCK = 8_841_220_451;

export type AssignableWingman = { id: string; displayName: string };

export type WingmanCandidate = {
  id: string;
  displayName: string;
  profileId: string | null;
  photoUrl: string | null;
  eligible: boolean;
  reason: string | null;
  current: boolean;
};

function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The booking's real start, and its end when the event stored one. Otherwise the start itself. */
function windowEnd(start: Date, endsAt: Date | string | null | undefined): Date {
  const end = asDate(endsAt);
  if (end && end.getTime() > start.getTime()) return end;
  return new Date(start.getTime() + 60_000);
}

export async function listAssignableWingmen(requestId: string): Promise<AssignableWingman[]> {
  const sql = getSql();
  const bookings = (await sql`
    SELECT starts_at, COALESCE(is_test_fixture, false) AS is_test_fixture
    FROM booking_requests WHERE id = ${requestId}::uuid LIMIT 1
  `) as Array<{ starts_at: Date | string; is_test_fixture: boolean }>;
  const startRaw = bookings[0]?.starts_at;
  const fixtureBooking = bookings[0]?.is_test_fixture === true;
  if (!startRaw) return [];
  const start = startRaw instanceof Date ? startRaw : new Date(String(startRaw));
  if (Number.isNaN(start.getTime())) return [];
  const date = miamiCalendarDate(start);
  const weekday = weekdayInZone(date);
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
    timeZone: "America/New_York",
  }).formatToParts(start);
  const minute =
    Number(parts.find((part) => part.type === "hour")?.value ?? 0) * 60 +
    Number(parts.find((part) => part.type === "minute")?.value ?? 0);

  const people = (await sql`
    SELECT w.id, w.display_name, COALESCE(w.is_test_fixture, false) AS is_test_fixture
    FROM wingmen w
    JOIN wingman_screening s ON s.wingman_id = w.id
    WHERE w.id = ${OWNER_OPERATED_WINGMAN_ID}::uuid
      AND w.verification_status = 'verified'
      AND s.bookable = true
      AND w.suspended_at IS NULL
      AND (
        COALESCE(w.is_test_fixture, false) = false
        AND COALESCE(w.public_hidden, false) = false
        OR (${fixtureBooking}::boolean AND COALESCE(w.is_test_fixture, false) = true)
      )
  `) as Array<{ id: string; display_name: string; is_test_fixture: boolean }>;

  const available: AssignableWingman[] = [];
  for (const person of people) {
    const windows = (await sql`
      SELECT weekday, start_minute, end_minute
      FROM wingman_availability
      WHERE wingman_id = ${person.id}::uuid
    `) as Array<{ weekday: number; start_minute: number; end_minute: number }>;
    const blackouts = (await sql`
      SELECT blackout_date::text AS blackout_date
      FROM wingman_blackouts
      WHERE wingman_id = ${person.id}::uuid
    `) as Array<{ blackout_date: string }>;
    const open = withinAvailability({
      weekday,
      minute,
      date,
      windows: windows.map((row) => ({ weekday: Number(row.weekday), start: Number(row.start_minute), end: Number(row.end_minute) })),
      blackouts: blackouts.map((row) => String(row.blackout_date).slice(0, 10)),
    });
    if (!open) continue;
    const taken = (await sql`
      SELECT 1
      FROM booking_requests
      WHERE assigned_wingman_id = ${person.id}::uuid
        AND id <> ${requestId}::uuid
        AND status IN ('wingman_assigned', 'confirmed', 'paid', 'in_progress', 'awaiting_wingman_assignment')
        AND starts_at = ${start.toISOString()}::timestamptz
      LIMIT 1
    `) as unknown[];
    if (taken.length > 0) continue;
    available.push({ id: String(person.id), displayName: String(person.display_name) });
  }
  return available;
}

/** Eligible and unavailable Wingmen for one booking. Assignment still rechecks this on the server. */
export async function listWingmanCandidates(requestId: string): Promise<WingmanCandidate[]> {
  const sql = getSql();
  const bookings = (await sql`
    SELECT r.starts_at, r.assigned_wingman_id, e.ends_at, COALESCE(r.is_test_fixture, false) AS is_test_fixture
    FROM booking_requests r
    LEFT JOIN events e ON e.id = r.event_id
    WHERE r.id = ${requestId}::uuid
    LIMIT 1
  `) as Array<{ starts_at: Date | string; assigned_wingman_id: string | null; ends_at: Date | string | null; is_test_fixture: boolean }>;
  const start = asDate(bookings[0]?.starts_at);
  if (!start || !bookings[0]) return [];
  const end = windowEnd(start, bookings[0].ends_at);
  const currentId = bookings[0].assigned_wingman_id ? String(bookings[0].assigned_wingman_id) : "";
  const fixtureBooking = bookings[0].is_test_fixture === true;
  const date = miamiCalendarDate(start);
  const weekday = weekdayInZone(date);
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
    timeZone: "America/New_York",
  }).formatToParts(start);
  const minute =
    Number(parts.find((part) => part.type === "hour")?.value ?? 0) * 60 +
    Number(parts.find((part) => part.type === "minute")?.value ?? 0);

  const people = (await sql`
    SELECT w.id, w.display_name, w.user_id, w.verification_status, w.suspended_at, w.public_hidden,
           COALESCE(w.is_test_fixture, false) AS is_test_fixture,
           u.email AS account_email,
           s.bookable,
           (pr.photo_url IS NOT NULL AND btrim(pr.photo_url) <> '') AS has_photo,
           substring(pr.photo_url from ';seq=([0-9]{10,16});') AS photo_seq,
           pr.updated_at
    FROM wingmen w
    LEFT JOIN wingman_screening s ON s.wingman_id = w.id
    LEFT JOIN profiles pr ON pr.id = w.user_id
    LEFT JOIN auth_users u ON u.id = w.user_id
    WHERE w.id = ${OWNER_OPERATED_WINGMAN_ID}::uuid
      AND (
        COALESCE(w.is_test_fixture, false) = false
        OR ${fixtureBooking}::boolean
      )
    ORDER BY w.display_name
    LIMIT 200
  `) as Array<Record<string, unknown>>;

  const candidates: WingmanCandidate[] = [];
  for (const person of people) {
    const id = String(person.id);
    const profileId = person.user_id ? String(person.user_id) : null;
    const photoUrl =
      person.has_photo === true && profileId
        ? staffProfilePhotoUrl(
            profileId,
            profilePhotoVersion({
              seq: person.photo_seq ? String(person.photo_seq) : null,
              updatedAt: person.updated_at instanceof Date || typeof person.updated_at === "string" ? person.updated_at : null,
            }),
          )
        : null;
    let reason: string | null = null;
    if (person.suspended_at) reason = "Suspended";
    else if (!ownerExemptionAllowed(id, String(person.account_email ?? ""))) reason = "Not available for assignment";
    else if (person.verification_status !== "verified" || person.bookable !== true) reason = "Incomplete approval";
    else if (person.is_test_fixture === true && !fixtureBooking) reason = "Test host — customer bookings need a real Wingman";
    else if (person.public_hidden === true && person.is_test_fixture !== true) reason = "Not available for assignment";
    if (!reason && id !== OWNER_OPERATED_WINGMAN_ID) reason = "Not available for assignment";
    if (!reason) {
      const windows = (await sql`
        SELECT weekday, start_minute, end_minute FROM wingman_availability WHERE wingman_id = ${id}::uuid
      `) as Array<{ weekday: number; start_minute: number; end_minute: number }>;
      const blackouts = (await sql`
        SELECT blackout_date::text AS blackout_date FROM wingman_blackouts WHERE wingman_id = ${id}::uuid
      `) as Array<{ blackout_date: string }>;
      const open = withinAvailability({
        weekday,
        minute,
        date,
        windows: windows.map((row) => ({ weekday: Number(row.weekday), start: Number(row.start_minute), end: Number(row.end_minute) })),
        blackouts: blackouts.map((row) => String(row.blackout_date).slice(0, 10)),
      });
      if (!open) reason = "Unavailable at this time";
    }
    if (!reason) {
      const taken = (await sql`
        SELECT 1
        FROM booking_requests o
        LEFT JOIN events oe ON oe.id = o.event_id
        WHERE o.assigned_wingman_id = ${id}::uuid
          AND o.id <> ${requestId}::uuid
          AND o.status IN ('wingman_assigned', 'confirmed', 'paid', 'in_progress', 'awaiting_wingman_assignment')
          AND o.starts_at < ${end.toISOString()}::timestamptz
          AND COALESCE(oe.ends_at, o.starts_at + interval '1 minute') > ${start.toISOString()}::timestamptz
        LIMIT 1
      `) as unknown[];
      if (taken.length > 0) reason = "Assigned to another booking";
    }
    const current = id === currentId;
    candidates.push({
      id,
      displayName: String(person.display_name || "Wingman"),
      profileId,
      photoUrl,
      eligible: reason == null,
      reason: current && reason == null ? null : reason,
      current,
    });
  }
  candidates.sort((a, b) => Number(b.current) - Number(a.current) || Number(b.eligible) - Number(a.eligible) || a.displayName.localeCompare(b.displayName));
  return candidates;
}

export async function lockRealCapacity(client: PoolClient): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [REAL_CAPACITY_LOCK]);
}

/**
 * Admin assigns Anderson after payment, and only once he is verified and bookable.
 * Every other Wingman is rejected. This never flips verification_status.
 */
export async function assignWingmanAfterPay(
  client: PoolClient,
  input: { requestId: string; wingmanId: string; actorId: string; expectedAssigneeId?: string | null },
): Promise<{ ok: true; hostName: string; unchanged?: boolean } | { ok: false; hostName?: string }> {
  const requestId = String(input.requestId ?? "").trim();
  const wingmanId = String(input.wingmanId ?? "").trim();
  if (!requestId || !wingmanId) throw new Error("Choose a booking and a Wingman.");

  const host = await client.query<{
    id: string;
    display_name: string;
    verification_status: string;
    bookable: boolean | null;
    is_test_fixture: boolean;
    account_email: string | null;
  }>(
    `SELECT w.id, w.display_name, w.verification_status, s.bookable,
            COALESCE(w.is_test_fixture, false) AS is_test_fixture,
            u.email AS account_email
     FROM wingmen w
     LEFT JOIN wingman_screening s ON s.wingman_id = w.id
     LEFT JOIN auth_users u ON u.id = w.user_id
     WHERE w.id = $1::uuid
     LIMIT 1`,
    [wingmanId],
  );
  const row = host.rows[0];
  if (!row) throw new Error("That Wingman was not found.");
  if (!ownerExemptionAllowed(row.id, row.account_email ?? "")) {
    throw new Error("Only Anderson can be assigned, and only after his verification is complete.");
  }
  if (row.verification_status !== "verified" || row.bookable !== true) {
    throw new Error("Anderson is not verified and bookable yet. Assignment does not change verification.");
  }

  const booking = await client.query<{ id: string; status: string; is_test_fixture: boolean }>(
    `SELECT id, status, COALESCE(is_test_fixture, false) AS is_test_fixture
     FROM booking_requests WHERE id = $1::uuid LIMIT 1`,
    [requestId],
  );
  if (!booking.rows[0]) throw new Error("That booking was not found.");
  if (row.is_test_fixture && booking.rows[0].is_test_fixture !== true) {
    throw new Error("A test Wingman can only be assigned to a labeled test booking.");
  }
  const status = booking.rows[0].status;
  if (!canAssignWingman(status)) {
    throw new Error("Assign a Wingman only after the booking is paid or awaiting assignment.");
  }
  const paidRow = await client.query<{ id: string }>(
    `SELECT id FROM payments WHERE request_id = $1::uuid AND status = 'paid' LIMIT 1`,
    [requestId],
  );
  if (paidRow.rows.length === 0) {
    // Phase 3: an admin may attest payment was received outside Stripe. That is an audit record,
    // never a payments row, so confirm (which needs a real paid payment) stays gated.
    const outside = await client.query<{ id: string }>(
      `SELECT id FROM booking_admin_actions WHERE request_id = $1::uuid AND action = $2 LIMIT 1`,
      [requestId, OUTSIDE_PAYMENT_ACTION],
    );
    if (outside.rows.length === 0) {
      throw new Error("Assign a Wingman only after payment is recorded as paid.");
    }
  }

  await lockRealCapacity(client);
  const fresh = await client.query<{
    status: string;
    assigned_wingman_id: string | null;
    starts_at: Date | string;
    ends_at: Date | string | null;
  }>(
    `SELECT r.status, r.assigned_wingman_id, r.starts_at, e.ends_at
     FROM booking_requests r
     LEFT JOIN events e ON e.id = r.event_id
     WHERE r.id = $1::uuid
     LIMIT 1`,
    [requestId],
  );
  const locked = fresh.rows[0];
  if (!locked) throw new Error("That booking was not found.");
  if (!canAssignWingman(locked.status)) {
    throw new Error("Assign a Wingman only after the booking is paid or awaiting assignment.");
  }
  const current = locked.assigned_wingman_id ? String(locked.assigned_wingman_id) : "";
  if (current === wingmanId) return { ok: true, hostName: row.display_name, unchanged: true };
  if (input.expectedAssigneeId !== undefined && String(input.expectedAssigneeId ?? "") !== current) {
    throw new Error("Another staff member assigned a Wingman. Reload this booking and pick again.");
  }
  const start = asDate(locked.starts_at);
  if (!start) throw new Error("This booking has no start time.");
  const end = windowEnd(start, locked.ends_at);
  const date = miamiCalendarDate(start);
  const weekday = weekdayInZone(date);
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
    timeZone: "America/New_York",
  }).formatToParts(start);
  const minute =
    Number(parts.find((part) => part.type === "hour")?.value ?? 0) * 60 +
    Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  const windows = await client.query<{ weekday: number; start_minute: number; end_minute: number }>(
    `SELECT weekday, start_minute, end_minute FROM wingman_availability WHERE wingman_id = $1::uuid`,
    [wingmanId],
  );
  const blackouts = await client.query<{ blackout_date: string }>(
    `SELECT blackout_date::text AS blackout_date FROM wingman_blackouts WHERE wingman_id = $1::uuid`,
    [wingmanId],
  );
  const open = withinAvailability({
    weekday,
    minute,
    date,
    windows: windows.rows.map((item) => ({ weekday: Number(item.weekday), start: Number(item.start_minute), end: Number(item.end_minute) })),
    blackouts: blackouts.rows.map((item) => String(item.blackout_date).slice(0, 10)),
  });
  if (!open) throw new Error("That Wingman is not available for this booking's time. Pick someone else.");
  const taken = await client.query(
    `SELECT 1
     FROM booking_requests o
     LEFT JOIN events oe ON oe.id = o.event_id
     WHERE o.assigned_wingman_id = $1::uuid
       AND o.id <> $2::uuid
       AND o.status IN ('wingman_assigned', 'confirmed', 'paid', 'in_progress', 'awaiting_wingman_assignment')
       AND o.starts_at < $4::timestamptz
       AND COALESCE(oe.ends_at, o.starts_at + interval '1 minute') > $3::timestamptz
     LIMIT 1`,
    [wingmanId, requestId, start.toISOString(), end.toISOString()],
  );
  if (taken.rows.length > 0) throw new Error("That Wingman is assigned to another booking at this time. Pick someone else.");

  await client.query(
    `UPDATE booking_requests
     SET assigned_wingman_id = $2::uuid,
         status = 'wingman_assigned',
         updated_at = now()
     WHERE id = $1::uuid`,
    [requestId, wingmanId],
  );
  await writeAudit(client, {
    actorId: input.actorId,
    entityType: "booking_request",
    entityId: requestId,
    action: "assign_wingman",
    fromState: locked.status,
    toState: "wingman_assigned",
    payload: { wingmanId, previousWingmanId: current || null, verifiedRequired: true },
  });
  return { ok: true, hostName: row.display_name };
}
