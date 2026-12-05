/**
 * Detect missed Vercel daily Event Sync cron (`triggered_by=secret`).
 * Schedule: 0 9 * * * UTC (see vercel.json / SYNC_POLICY.dailyFullSyncCron).
 */

import type { PoolClient } from "pg";
import { SYNC_POLICY } from "@/lib/events/sync-policy";

const GRACE_MS = 90 * 60 * 1000; // 90 minutes after 09:00 UTC
const DEDUPE_HOURS = 20;

export type MissedCronStatus = {
  expectedCron: typeof SYNC_POLICY.dailyFullSyncCron;
  lastSecretSyncAt: string | null;
  missed: boolean;
  message: string | null;
  alertInserted: boolean;
};

function expectedWindowStart(now: Date): Date {
  // Most recent 09:00 UTC that should already have completed (with grace).
  const todayNine = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 9, 0, 0, 0));
  if (now.getTime() >= todayNine.getTime() + GRACE_MS) return todayNine;
  return new Date(todayNine.getTime() - 24 * 60 * 60 * 1000);
}

export type MissedCronAssessment = {
  missed: boolean;
  message: string | null;
  windowStart: Date;
};

/** Pure check: did the daily 09:00 UTC secret-triggered sync land inside the expected window? */
export function assessMissedDailyCron(lastSecretSyncAt: string | null, now = new Date()): MissedCronAssessment {
  const windowStart = expectedWindowStart(now);
  const lastMs = lastSecretSyncAt ? Date.parse(lastSecretSyncAt) : 0;
  const missed = !lastSecretSyncAt || lastMs < windowStart.getTime();
  if (!missed) return { missed: false, message: null, windowStart };
  const message = lastSecretSyncAt
    ? `Daily Event Sync cron missed. Last secret run was ${lastSecretSyncAt.slice(0, 19)}Z; expected after ${windowStart.toISOString().slice(0, 19)}Z (${SYNC_POLICY.dailyFullSyncCron} UTC).`
    : `Daily Event Sync cron missed. No secret-triggered sync_runs found; expected ${SYNC_POLICY.dailyFullSyncCron} UTC.`;
  return { missed: true, message, windowStart };
}

export async function evaluateMissedDailyCron(
  client: PoolClient,
  now = new Date(),
): Promise<MissedCronStatus> {
  const last = await client.query<{ started_at: string | null }>(
    `SELECT max(started_at)::text AS started_at
     FROM sync_runs
     WHERE triggered_by = 'secret'`,
  );
  const lastSecretSyncAt = last.rows[0]?.started_at ?? null;
  const windowStart = expectedWindowStart(now);
  const lastMs = lastSecretSyncAt ? Date.parse(lastSecretSyncAt) : 0;
  const missed = !lastSecretSyncAt || lastMs < windowStart.getTime();

  if (!missed) {
    return {
      expectedCron: SYNC_POLICY.dailyFullSyncCron,
      lastSecretSyncAt,
      missed: false,
      message: null,
      alertInserted: false,
    };
  }

  const message = lastSecretSyncAt
    ? `Daily Event Sync cron missed. Last secret run was ${lastSecretSyncAt.slice(0, 19)}Z; expected after ${windowStart.toISOString().slice(0, 19)}Z (${SYNC_POLICY.dailyFullSyncCron} UTC).`
    : `Daily Event Sync cron missed. No secret-triggered sync_runs found; expected ${SYNC_POLICY.dailyFullSyncCron} UTC.`;

  const existing = await client.query<{ id: string }>(
    `SELECT id::text AS id FROM admin_alerts
     WHERE kind = 'missed_cron'
       AND acknowledged_at IS NULL
       AND created_at > now() - ($1::text || ' hours')::interval
     LIMIT 1`,
    [String(DEDUPE_HOURS)],
  );

  let alertInserted = false;
  if (!existing.rows[0]) {
    await client.query(
      `INSERT INTO admin_alerts (kind, message) VALUES ('missed_cron', $1)`,
      [message],
    );
    alertInserted = true;
  }

  return {
    expectedCron: SYNC_POLICY.dailyFullSyncCron,
    lastSecretSyncAt,
    missed: true,
    message,
    alertInserted,
  };
}
