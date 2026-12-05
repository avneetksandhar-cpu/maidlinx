import { dataUrlSeq } from "@/lib/profile/avatar-bytes";
import { isUploadSeq, photoGeneration, shouldCommitPhoto } from "@/lib/storage/photo-generation";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Staff-only photo URL. The path is the profile id, so two people who share a
 * display name still resolve to different photos.
 */
export function staffProfilePhotoUrl(profileId: string, version: string | number | null | undefined): string | null {
  if (!UUID.test(profileId)) return null;
  const stamp = version == null || version === "" ? "0" : String(version);
  return `/api/operator/profile-photo/${profileId}?v=${encodeURIComponent(stamp)}`;
}

/**
 * Cache-bust token. A generation already baked into the stored URL wins.
 * Otherwise the profile updated_at stamp is used, matching /api/account/avatar?v=.
 */
export function profilePhotoVersion(input: {
  photoUrl?: string | null;
  updatedAt?: string | Date | null;
  seq?: string | null;
}): string {
  if (input.seq && isUploadSeq(input.seq)) return input.seq;
  const embedded = dataUrlSeq(input.photoUrl);
  if (embedded) return embedded;
  const fromPath = photoGeneration(input.photoUrl);
  if (fromPath != null) return fromPath.toString();
  const raw = input.updatedAt;
  const ms = raw instanceof Date ? raw.getTime() : raw ? Date.parse(String(raw)) : NaN;
  return Number.isFinite(ms) ? String(ms) : "0";
}

/** Same rule as venue and Wingman uploads: a missing generation may be replaced; an older seq may not. */
export function shouldCommitProfilePhoto(current: string | null | undefined, seq: string | null): boolean {
  const generation = dataUrlSeq(current) ?? photoGeneration(current);
  const standIn = generation == null ? null : `/p/${generation}.jpg`;
  return shouldCommitPhoto(standIn, seq);
}
