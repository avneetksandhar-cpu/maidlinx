import { getSql } from "@/lib/neon";

/**
 * Database-backed fallback for admin venue/event photos when Supabase Storage env is not set
 * (e.g. Vercel production). Bytes live in Neon; public URLs keep the same
 * `/photos/{venues|events}/...` shape as local/dev files and are served by
 * `/api/venue-assets/...` through a fallback rewrite in next.config.ts.
 */

const OBJECT_PATH = /^(venues|events|profiles)\/[0-9a-f-]{36}(\/[0-9]{10,16}|\/logo|\/gallery\/\d{1,2})?\.(jpg|png|webp)$/i;

export function isVenueAssetObjectPath(objectPath: string): boolean {
  return OBJECT_PATH.test(objectPath);
}

/** `/photos/venues/x.jpg?v=1` -> `venues/x.jpg`, or null when it is not one of ours. */
export function objectPathFromPhotoUrl(photoUrl: string): string | null {
  const clean = photoUrl.split(/[?#]/)[0] ?? "";
  if (!clean.startsWith("/photos/")) return null;
  const objectPath = clean.slice("/photos/".length);
  return isVenueAssetObjectPath(objectPath) ? objectPath : null;
}

export function databaseAssetsAvailable(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.DATABASE_URL?.trim() || env.DATABASE_URL_UNPOOLED?.trim());
}

let ensured = false;

async function ensureTable() {
  if (ensured) return;
  await getSql()`
    CREATE TABLE IF NOT EXISTS venue_asset_files (
      object_path text PRIMARY KEY,
      mime text NOT NULL,
      data_base64 text NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  ensured = true;
}

export async function saveVenueAssetFile(input: {
  objectPath: string;
  mime: string;
  bytes: Uint8Array;
  removePaths?: string[];
}): Promise<{ photoUrl: string }> {
  if (!isVenueAssetObjectPath(input.objectPath)) throw new Error("Invalid photo path.");
  await ensureTable();
  const sql = getSql();
  const base64 = Buffer.from(input.bytes).toString("base64");
  await sql`
    INSERT INTO venue_asset_files (object_path, mime, data_base64, updated_at)
    VALUES (${input.objectPath}::text, ${input.mime}::text, ${base64}::text, now())
    ON CONFLICT (object_path)
    DO UPDATE SET mime = EXCLUDED.mime, data_base64 = EXCLUDED.data_base64, updated_at = now()
  `;
  const stale = (input.removePaths ?? []).filter((path) => path !== input.objectPath && isVenueAssetObjectPath(path));
  if (stale.length > 0) {
    await sql`DELETE FROM venue_asset_files WHERE object_path = ANY(${stale}::text[])`;
  }
  return { photoUrl: `/photos/${input.objectPath}?v=${Date.now()}` };
}

export async function readVenueAssetFile(objectPath: string): Promise<{ mime: string; bytes: Buffer } | null> {
  if (!isVenueAssetObjectPath(objectPath)) return null;
  await ensureTable();
  const rows = (await getSql()`
    SELECT mime, data_base64 FROM venue_asset_files WHERE object_path = ${objectPath}::text LIMIT 1
  `) as Array<{ mime: string; data_base64: string }>;
  const row = rows[0];
  if (!row) return null;
  return { mime: row.mime, bytes: Buffer.from(row.data_base64, "base64") };
}

export async function deleteVenueAssetFile(objectPath: string): Promise<void> {
  if (!isVenueAssetObjectPath(objectPath)) return;
  await ensureTable();
  await getSql()`DELETE FROM venue_asset_files WHERE object_path = ${objectPath}::text`;
}
