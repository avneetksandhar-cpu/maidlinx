/**
 * The three schedule paths share this module:
 * admin save, event import, and the daily sync.
 * Google failures are swallowed so a listing stays bookable.
 */

import { getPool } from "@/lib/db";
import {
  applyScheduleTouches,
  processVenue,
  retryUnresolvedSchedules,
  writeScheduleMeta,
  type ScheduleTouch,
} from "@/lib/places/schedule-store";
import { isManualAdminListing } from "@/lib/events/sync-policy";
import type { ScheduleStatus } from "@/lib/events/source-schedule";

export async function scheduleVenueSaved(venueId: string) {
  try {
    return await processVenue(venueId);
  } catch {
    return { status: "failed" as const, placeLookup: false, placeId: null, reason: "error" };
  }
}

export async function scheduleListingSaved(eventId: string) {
  try {
    const result = await getPool().query<{
      venue_id: string;
      local_time_text: string | null;
      external_id: string | null;
      slug: string | null;
      ends_at: Date | null;
    }>(
      `SELECT e.venue_id::text, e.local_time_text, e.external_id, s.slug, e.ends_at
       FROM events e
       LEFT JOIN event_sources s ON s.id = e.primary_source_id
       WHERE e.id = $1::uuid`,
      [eventId],
    );
    const row = result.rows[0];
    if (!row) return { processed: false, reason: "missing" };
    const manual = isManualAdminListing({ sourceSlug: row.slug, externalId: row.external_id });
    const match = await processVenue(row.venue_id);
    const tba = /tba/i.test(String(row.local_time_text ?? ""));
    const status: ScheduleStatus | null = tba ? "tba" : "scheduled";
    await writeScheduleMeta({
      eventId,
      sourceSlug: row.slug,
      timeTba: tba,
      scheduleStatus: status,
      endLocalTimeText: null,
      manual,
    });
    return {
      processed: true,
      place: match.status,
      placeLookup: match.placeLookup,
      placeId: match.placeId ? "saved" : null,
      manual,
    };
  } catch {
    return { processed: false, reason: "error" };
  }
}

export async function scheduleAfterSync(touches: ScheduleTouch[]): Promise<void> {
  await applyScheduleTouches(touches);
}

export async function scheduleDailyRetry(): Promise<{ retried: number }> {
  try {
    return await retryUnresolvedSchedules();
  } catch {
    return { retried: 0 };
  }
}

export type { ScheduleTouch };
