import type { PoolClient } from "pg";
import { predictHqToken, ticketmasterApiKey } from "@/lib/events/auth";
import { evaluateMissedDailyCron } from "@/lib/events/missed-cron";
import { auditEventPhoto } from "@/lib/events/photos";
import { nextScheduledDailySyncUtc, pricingStatusFromCents, SYNC_POLICY } from "@/lib/events/sync-policy";

const PUBLIC_WHERE = `
  e.discovery_status IN ('discovery_ready', 'bookable')
  AND COALESCE(e.is_test_fixture, false) = false
  AND e.import_status = 'approved'
  AND e.stale = false
  AND e.hidden_at IS NULL
  AND e.merged_into_id IS NULL
  AND e.booking_status <> 'CANCELLED'
  AND COALESCE(e.ends_at, e.starts_at) + interval '6 hours' > now()
`;

export type DiscoveryOpsMetrics = {
  totalActive: number;
  withVerifiedPhotos: number;
  missingPhotos: number;
  missingPrices: number;
  hasPrice: number;
  checkoutReady: number;
  fulfillmentReview: number;
  pendingImports: number;
  pendingReview: number;
  failedImports: number;
  lastSuccessfulSync: string | null;
  lastRunImported: number;
  lastRunUpdated: number;
  lastRunSkipped: number;
  lastRunDuplicates: number;
  lastRunExpired: number;
  lastRunFailed: number;
  lastRunStatus: string | null;
  lastRunTriggeredBy: string | null;
  lastRunError: string | null;
  lastSecretSyncAt: string | null;
  missedCron: boolean;
  missedCronMessage: string | null;
  nextScheduledSync: string;
  sixHourCronStatus: typeof SYNC_POLICY.sixHourCronStatus;
  dailyFullSyncCron: typeof SYNC_POLICY.dailyFullSyncCron;
  ticketmasterConfigured: boolean;
  predictHqConfigured: boolean;
  missingApiKeys: string[];
};

export async function loadDiscoveryOpsMetrics(client: PoolClient): Promise<DiscoveryOpsMetrics> {
  const events = await client.query<{
    id: string;
    name: string;
    image_url: string | null;
    image_usage_verified: boolean;
    image_attribution: string | null;
    experience_price_cents: number | null;
    experience_category: string | null;
    category: string | null;
    event_type: string | null;
    has_bookable_offer: boolean;
  }>(
    `SELECT e.id::text AS id, e.name, e.image_url, e.image_usage_verified, e.image_attribution,
            e.experience_price_cents, e.experience_category, e.category, e.event_type,
            EXISTS (
              SELECT 1 FROM wingman_event_offers o
              WHERE o.event_id = e.id AND o.bookable = true
                AND COALESCE(o.is_test_fixture, false) = false
            ) AS has_bookable_offer
     FROM events e
     WHERE ${PUBLIC_WHERE}`,
  );

  let withVerifiedPhotos = 0;
  let missingPhotos = 0;
  let missingPrices = 0;
  let hasPrice = 0;
  let checkoutReady = 0;
  let fulfillmentReview = 0;

  for (const row of events.rows) {
    const photo = auditEventPhoto(row);
    if (photo.status === "verified_official") withVerifiedPhotos += 1;
    else missingPhotos += 1;

    const priced = pricingStatusFromCents(row.experience_price_cents) === "has_price";
    if (priced) {
      hasPrice += 1;
      // Checkout-ready = admin-approved stored price on a public listing (no invented fare).
      checkoutReady += 1;
      if (!row.has_bookable_offer) fulfillmentReview += 1;
    } else {
      missingPrices += 1;
    }
  }

  const sync = await client.query<{ last_successful_sync: string | null }>(
    `SELECT max(last_success_at)::text AS last_successful_sync FROM event_sources`,
  );
  const failed = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM sync_runs
     WHERE status = 'failed' AND started_at > now() - interval '14 days'`,
  );
  const pending = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM events
     WHERE import_status = 'pending' AND merged_into_id IS NULL`,
  );
  const pendingReview = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM events e
     WHERE e.merged_into_id IS NULL
       AND (
         e.import_status = 'pending'
         OR (
           e.booking_status = 'DISCOVERY_ONLY'
           AND e.discovery_status IN ('discovery_ready', 'draft')
           AND (
             e.experience_price_cents IS NULL
             OR e.experience_price_cents < 1
             OR e.experience_category IS NULL
             OR COALESCE(e.image_usage_verified, false) = false
           )
         )
       )`,
  );
  const lastBatch = await client.query<{
    batch_started: string | null;
    imported: number;
    updated: number;
    skipped: number;
    duplicates: number;
    expired: number;
    failed: number;
    last_error: string | null;
  }>(
    `WITH latest AS (
       SELECT max(started_at) AS batch_started FROM sync_runs
     )
     SELECT
       l.batch_started::text AS batch_started,
       COALESCE(SUM(r.created_count), 0)::int AS imported,
       COALESCE(SUM(r.updated_count), 0)::int AS updated,
       COALESCE(COUNT(*) FILTER (WHERE r.status = 'skipped'), 0)::int AS skipped,
       COALESCE(SUM(r.merged_count), 0)::int AS duplicates,
       COALESCE(SUM(r.stale_count), 0)::int AS expired,
       COALESCE(COUNT(*) FILTER (WHERE r.status = 'failed'), 0)::int AS failed,
       (
         SELECT r2.error_message FROM sync_runs r2
         WHERE r2.status = 'failed'
         ORDER BY r2.started_at DESC
         LIMIT 1
       ) AS last_error
     FROM latest l
     LEFT JOIN sync_runs r
       ON r.started_at >= l.batch_started - interval '2 minutes'
      AND r.started_at <= l.batch_started + interval '30 minutes'
     GROUP BY l.batch_started`,
  );
  const lastStatus = await client.query<{ status: string | null; triggered_by: string | null }>(
    `SELECT status::text AS status, triggered_by::text AS triggered_by
     FROM sync_runs ORDER BY started_at DESC LIMIT 1`,
  );
  const lastSecret = await client.query<{ started_at: string | null }>(
    `SELECT max(started_at)::text AS started_at FROM sync_runs WHERE triggered_by = 'secret'`,
  );
  const missed = await evaluateMissedDailyCron(client);

  const missingApiKeys: string[] = [];
  const ticketmasterConfigured = Boolean(ticketmasterApiKey());
  const predictHqConfigured = Boolean(predictHqToken());
  if (!ticketmasterConfigured) missingApiKeys.push("TICKETMASTER_API_KEY");
  if (!predictHqConfigured) missingApiKeys.push("PREDICTHQ_TOKEN");
  missingApiKeys.push("PARTNER_FEED (disabled stub — no key)");

  const batch = lastBatch.rows[0];
  return {
    totalActive: events.rows.length,
    withVerifiedPhotos,
    missingPhotos,
    missingPrices,
    hasPrice,
    checkoutReady,
    fulfillmentReview,
    pendingImports: pending.rows[0]?.count ?? 0,
    pendingReview: pendingReview.rows[0]?.count ?? 0,
    failedImports: failed.rows[0]?.count ?? 0,
    lastSuccessfulSync: sync.rows[0]?.last_successful_sync ?? null,
    lastRunImported: batch?.imported ?? 0,
    lastRunUpdated: batch?.updated ?? 0,
    lastRunSkipped: batch?.skipped ?? 0,
    lastRunDuplicates: batch?.duplicates ?? 0,
    lastRunExpired: batch?.expired ?? 0,
    lastRunFailed: batch?.failed ?? 0,
    lastRunStatus: lastStatus.rows[0]?.status ?? null,
    lastRunTriggeredBy: lastStatus.rows[0]?.triggered_by ?? null,
    lastRunError: batch?.last_error ?? null,
    lastSecretSyncAt: lastSecret.rows[0]?.started_at ?? null,
    missedCron: missed.missed,
    missedCronMessage: missed.message,
    nextScheduledSync: nextScheduledDailySyncUtc().toISOString(),
    sixHourCronStatus: SYNC_POLICY.sixHourCronStatus,
    dailyFullSyncCron: SYNC_POLICY.dailyFullSyncCron,
    ticketmasterConfigured,
    predictHqConfigured,
    missingApiKeys,
  };
}
