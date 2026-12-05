import type { AuthUser } from "@/lib/auth/types";
import { occupyingStatuses } from "@/lib/catalog/guest-list";
import { occupiedSeatsSql } from "@/lib/catalog/party-size";
import { getPool, withUserContext } from "@/lib/db";
import { instantKey, validateSchedule, type EventSchedule } from "@/lib/events/availability";
import { writeAudit } from "@/lib/marketplace/audit";

const UUID = /^[0-9a-f-]{36}$/i;

function ids(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => UUID.test(value)))];
}

/** Seats already held, keyed by event id then minute-precision UTC start. */
export async function slotDemandForEvents(eventIds: string[]): Promise<Record<string, Record<string, number>>> {
  const clean = ids(eventIds);
  const demand: Record<string, Record<string, number>> = {};
  if (clean.length === 0) return demand;
  const result = await getPool().query<{ event_id: string; starts_at: Date | string; seats: number }>(
    `SELECT r.event_id::text AS event_id, r.starts_at,
            COALESCE(SUM(${occupiedSeatsSql("e.experience_category", "r.group_size")}), 0)::int AS seats
     FROM booking_requests r
     JOIN events e ON e.id = r.event_id
     WHERE r.event_id = ANY($1::uuid[])
       AND COALESCE(r.is_test_fixture, false) = false
       AND r.status::text = ANY($2::text[])
     GROUP BY r.event_id, r.starts_at`,
    [clean, [...occupyingStatuses()]],
  );
  for (const row of result.rows) {
    const key = instantKey(row.starts_at instanceof Date ? row.starts_at.toISOString() : String(row.starts_at));
    if (!key) continue;
    const bucket = demand[row.event_id] ?? {};
    bucket[key] = Number(row.seats ?? 0);
    demand[row.event_id] = bucket;
  }
  return demand;
}

export async function saveEventAvailability(user: AuthUser, eventId: string, schedule: EventSchedule) {
  if (!UUID.test(eventId)) throw new Error("Event not found.");
  const parsed = validateSchedule(schedule);
  if (!parsed.ok) throw new Error(parsed.error);
  return withUserContext(user, async (client) => {
    const current = await client.query("SELECT id FROM events WHERE id = $1", [eventId]);
    if (!current.rows[0]) throw new Error("Event not found.");
    await client.query(`UPDATE events SET availability = $2::jsonb, updated_at = now() WHERE id = $1`, [
      eventId,
      JSON.stringify(parsed.value),
    ]);
    await writeAudit(client, {
      actorId: user.id,
      entityType: "event",
      entityId: eventId,
      action: "save_availability",
      payload: {
        bookingEnabled: parsed.value.bookingEnabled,
        slots: parsed.value.slots.length,
      },
    });
    return parsed.value;
  });
}

/** Write one schedule onto this event and any other existing events. Prices stay untouched. */
export async function applyEventAvailability(
  user: AuthUser,
  eventIds: string[],
  schedule: EventSchedule,
) {
  const clean = ids(eventIds);
  if (clean.length === 0) throw new Error("Choose at least one event.");
  const parsed = validateSchedule(schedule);
  if (!parsed.ok) throw new Error(parsed.error);
  return withUserContext(user, async (client) => {
    const found = await client.query<{ id: string }>(
      "SELECT id::text AS id FROM events WHERE id = ANY($1::uuid[])",
      [clean],
    );
    if (found.rows.length === 0) throw new Error("Event not found.");
    await client.query(`UPDATE events SET availability = $2::jsonb, updated_at = now() WHERE id = ANY($1::uuid[])`, [
      found.rows.map((row) => row.id),
      JSON.stringify(parsed.value),
    ]);
    for (const row of found.rows) {
      await writeAudit(client, {
        actorId: user.id,
        entityType: "event",
        entityId: row.id,
        action: "apply_availability",
        payload: { slots: parsed.value.slots.length, bookingEnabled: parsed.value.bookingEnabled },
      });
    }
    return { updated: found.rows.map((row) => row.id), availability: parsed.value };
  });
}
