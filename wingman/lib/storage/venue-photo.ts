import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { isUploadSeq } from "@/lib/storage/photo-generation";
import { prepareStoredImage } from "@/lib/storage/prepare-image";
import { createSupabaseStorageAdmin } from "@/lib/storage/supabase-admin";
import {
  databaseAssetsAvailable,
  deleteVenueAssetFile,
  isVenueAssetObjectPath,
  objectPathFromPhotoUrl,
  saveVenueAssetFile,
} from "@/lib/storage/venue-asset-db";

export const VENUE_PHOTO_MAX_BYTES = 1_500_000;
export const VENUE_PHOTOS_BUCKET = "venue-photos";

export function supabaseStorageConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

/** @deprecated Use supabaseStorageConfigured — Blob storage has been removed. */
export function blobStorageConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return supabaseStorageConfigured(env);
}

export function onVercelRuntime(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.VERCEL);
}

export function venuePhotoObjectPath(venueId: string, extension: "jpg" | "png" | "webp"): string {
  return `venues/${venueId}.${extension}`;
}

export type VenueAssetKind = "hero" | "logo" | "gallery";

export const VENUE_GALLERY_SLOT_MAX = 11;

/**
 * Object path for a venue asset:
 *   hero    -> venues/{id}.ext
 *   logo    -> venues/{id}/logo.ext
 *   gallery -> venues/{id}/gallery/{n}.ext
 */
export function venueAssetObjectPath(input: {
  venueId: string;
  kind: VenueAssetKind;
  extension: "jpg" | "png" | "webp";
  galleryIndex?: number;
}): string {
  const { venueId, kind, extension } = input;
  if (kind === "hero") return venuePhotoObjectPath(venueId, extension);
  if (kind === "logo") return `venues/${venueId}/logo.${extension}`;
  const index = normalizeGalleryIndex(input.galleryIndex);
  return `venues/${venueId}/gallery/${index}.${extension}`;
}

export function normalizeGalleryIndex(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 0) return 0;
  return Math.min(n, VENUE_GALLERY_SLOT_MAX);
}

export function adminPhotoObjectPath(
  kind: "venues" | "events",
  id: string,
  extension: "jpg" | "png" | "webp",
): string {
  return `${kind}/${id}.${extension}`;
}

/** Build the public CDN URL for an object in the venue-photos bucket. */
export function venuePhotoPublicUrl(supabaseUrl: string, objectPath: string): string {
  const root = supabaseUrl.replace(/\/$/, "");
  const cleaned = objectPath.replace(/^\//, "");
  return `${root}/storage/v1/object/public/${VENUE_PHOTOS_BUCKET}/${cleaned}`;
}

export type VenuePhotoStoreResult =
  | { ok: true; photoUrl: string; backend: "supabase" | "local" | "database" }
  | { ok: false; error: string };

function contentTypeFor(extension: "jpg" | "png" | "webp"): string {
  if (extension === "jpg") return "image/jpeg";
  if (extension === "png") return "image/png";
  return "image/webp";
}

/**
 * Prefer Supabase Storage when NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set.
 * Local disk remains a local/dev fallback. On Vercel without Supabase Storage, fail clearly.
 */
export async function storeVenuePhoto(input: {
  venueId: string;
  bytes: Uint8Array;
  env?: Record<string, string | undefined>;
}): Promise<VenuePhotoStoreResult> {
  return storeAdminPhoto({ kind: "venues", id: input.venueId, bytes: input.bytes, env: input.env });
}

/** Hero (cover), logo, or gallery-slot upload for a venue. */
export async function storeVenueAsset(input: {
  venueId: string;
  kind: VenueAssetKind;
  bytes: Uint8Array;
  galleryIndex?: number;
  env?: Record<string, string | undefined>;
}): Promise<VenuePhotoStoreResult> {
  if (input.kind === "hero") {
    return storeVenuePhoto({ venueId: input.venueId, bytes: input.bytes, env: input.env });
  }
  return storeObjectAsset({
    pathFor: (extension) =>
      venueAssetObjectPath({ venueId: input.venueId, kind: input.kind, extension, galleryIndex: input.galleryIndex }),
    bytes: input.bytes,
    env: input.env,
  });
}

export async function storeEventPhoto(input: {
  eventId: string;
  bytes: Uint8Array;
  env?: Record<string, string | undefined>;
}): Promise<VenuePhotoStoreResult> {
  return storeAdminPhoto({ kind: "events", id: input.eventId, bytes: input.bytes, env: input.env });
}

export async function storeAdminPhoto(input: {
  kind: "venues" | "events";
  id: string;
  bytes: Uint8Array;
  env?: Record<string, string | undefined>;
}): Promise<VenuePhotoStoreResult> {
  return storeObjectAsset({
    pathFor: (extension) => adminPhotoObjectPath(input.kind, input.id, extension),
    bytes: input.bytes,
    env: input.env,
  });
}

/** One object per attempt: venues|events|profiles/{id}/{seq}.ext. An older seq cannot overwrite a newer file. */
export async function storeVersionedPhoto(input: {
  kind: "venues" | "events" | "profiles";
  id: string;
  seq: string;
  bytes: Uint8Array;
  env?: Record<string, string | undefined>;
}): Promise<VenuePhotoStoreResult> {
  if (!isUploadSeq(input.seq)) return { ok: false, error: "Upload expired. Try the photo again." };
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) return { ok: false, error: "Choose a listing first." };
  return storeObjectAsset({
    pathFor: (extension) => `${input.kind}/${input.id}/${input.seq}.${extension}`,
    bytes: input.bytes,
    env: input.env,
  });
}

async function storeObjectAsset(input: {
  pathFor: (extension: "jpg" | "png" | "webp") => string;
  bytes: Uint8Array;
  env?: Record<string, string | undefined>;
}): Promise<VenuePhotoStoreResult> {
  const env = input.env ?? process.env;
  const prepared = await prepareStoredImage(input.bytes);
  if (!prepared.ok) return { ok: false, error: prepared.error };
  const extension = prepared.extension;
  const bytes = prepared.bytes;

  const objectPath = input.pathFor(extension);
  const contentType = contentTypeFor(extension);

  if (supabaseStorageConfigured(env)) {
    const admin = createSupabaseStorageAdmin(env);
    if (!admin) {
      return {
        ok: false,
        error:
          "Durable photo storage is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on Vercel (see ops/SUPABASE_STORAGE_SETUP.md).",
      };
    }

    // Drop sibling extensions so a JPG→PNG replace does not leave a stale object.
    const siblings = (["jpg", "png", "webp"] as const)
      .filter((ext) => ext !== extension)
      .map((ext) => input.pathFor(ext));
    await admin.storage.from(VENUE_PHOTOS_BUCKET).remove(siblings);

    const { error } = await admin.storage.from(VENUE_PHOTOS_BUCKET).upload(objectPath, bytes, {
      contentType,
      upsert: true,
      cacheControl: "0",
    });
    if (error) {
      return { ok: false, error: error.message || "Could not upload the photo." };
    }

    const photoUrl = venuePhotoPublicUrl(env.NEXT_PUBLIC_SUPABASE_URL!.trim(), objectPath);
    return { ok: true, photoUrl, backend: "supabase" };
  }

  if (onVercelRuntime(env)) {
    // No Supabase env: keep the upload durable in the Wingman database instead of failing.
    if (databaseAssetsAvailable(env) && isVenueAssetObjectPath(objectPath)) {
      try {
        const saved = await saveVenueAssetFile({
          objectPath,
          mime: contentType,
          bytes,
          removePaths: (["jpg", "png", "webp"] as const)
            .filter((ext) => ext !== extension)
            .map((ext) => input.pathFor(ext)),
        });
        return { ok: true, photoUrl: saved.photoUrl, backend: "database" };
      } catch {
        return { ok: false, error: "Could not save the photo. Try again in a moment." };
      }
    }
    return {
      ok: false,
      error:
        "Durable photo storage is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on Vercel (see ops/SUPABASE_STORAGE_SETUP.md).",
    };
  }

  const localPath = path.join(process.cwd(), "public", "photos", objectPath);
  await mkdir(path.dirname(localPath), { recursive: true });
  await writeFile(localPath, bytes);
  return { ok: true, photoUrl: `/photos/${objectPath}`, backend: "local" };
}

/** Admin-only: remove a venue photo object from Supabase Storage when the path is ours. */
export async function deleteVenuePhotoObject(input: {
  photoUrl: string;
  env?: Record<string, string | undefined>;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const env = input.env ?? process.env;
  if (!supabaseStorageConfigured(env)) {
    const dbPath = objectPathFromPhotoUrl(input.photoUrl);
    if (dbPath && onVercelRuntime(env) && databaseAssetsAvailable(env)) {
      try {
        await deleteVenueAssetFile(dbPath);
      } catch {
        return { ok: false, error: "Could not delete the venue photo." };
      }
    }
    return { ok: true };
  }
  const root = env.NEXT_PUBLIC_SUPABASE_URL!.trim().replace(/\/$/, "");
  const prefix = `${root}/storage/v1/object/public/${VENUE_PHOTOS_BUCKET}/`;
  if (!input.photoUrl.startsWith(prefix)) {
    return { ok: true };
  }
  const objectPath = input.photoUrl.slice(prefix.length).split(/[?#]/)[0];
  const admin = createSupabaseStorageAdmin(env);
  if (!admin) {
    return {
      ok: false,
      error:
        "Durable photo storage is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on Vercel (see ops/SUPABASE_STORAGE_SETUP.md).",
    };
  }
  const { error } = await admin.storage.from(VENUE_PHOTOS_BUCKET).remove([objectPath]);
  if (error) {
    return { ok: false, error: error.message || "Could not delete the venue photo." };
  }
  return { ok: true };
}
