import { getSql } from "@/lib/neon";
import type { AcquisitionSource } from "@/lib/analytics/attribution";
import type { ProductEventName } from "@/lib/analytics/events";
import type { CleanEvent } from "@/lib/analytics/privacy";
import { runQuietly } from "@/lib/analytics/schedule";

export type RecordedEvent = CleanEvent;

export function serverEvent(input: {
  name: ProductEventName;
  visitorId?: string | null;
  userId?: string | null;
  experienceId?: string | null;
  wingmanId?: string | null;
  bookingId?: string | null;
  source?: AcquisitionSource | null;
  campaign?: string | null;
  amountCents?: number | null;
  dedupeKey?: string | null;
}): CleanEvent {
  return {
    name: input.name,
    visitorId: input.visitorId ?? null,
    userId: input.userId ?? null,
    market: "miami",
    experienceId: input.experienceId ?? null,
    wingmanId: input.wingmanId ?? null,
    bookingId: input.bookingId ?? null,
    source: input.source ?? null,
    campaign: input.campaign ?? null,
    amountCents: input.amountCents ?? null,
    dedupeKey: input.dedupeKey ?? null,
  };
}

export function recordProductEvent(event: RecordedEvent): void {
  runQuietly(() => persistProductEvent(event));
}

export async function persistProductEvent(event: RecordedEvent): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO product_events (
      event_name, visitor_id, user_id, market, experience_id, wingman_id, booking_id, source, campaign, amount_cents, dedupe_key
    ) VALUES (
      ${event.name},
      ${event.visitorId},
      ${event.userId},
      ${event.market},
      ${event.experienceId},
      ${event.wingmanId},
      ${event.bookingId},
      ${event.source},
      ${event.campaign},
      ${event.amountCents},
      ${event.dedupeKey}
    )
    ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  `;
}
