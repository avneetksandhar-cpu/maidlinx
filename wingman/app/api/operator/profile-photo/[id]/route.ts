import { NextResponse } from "next/server";
import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { assessAvatarBytes, dataUrlToBytes } from "@/lib/profile/avatar-bytes";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";
import { saveCustomerAvatar } from "@/lib/profile/store";
import { getSql } from "@/lib/neon";
import { prepareStoredImage } from "@/lib/storage/prepare-image";
import { isUploadSeq, nextUploadSeq } from "@/lib/storage/photo-generation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Operator-only bytes for a customer profile photo.
 * The id is the profile id. Customer-facing pages keep using the session-scoped avatar route.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  if (!UUID.test(id)) return new NextResponse(null, { status: 404 });

  const rows = (await getSql()`
    SELECT photo_url
    FROM profiles
    WHERE id = ${id}::uuid
    LIMIT 1
  `) as Array<{ photo_url: string | null }>;
  const image = dataUrlToBytes(String(rows[0]?.photo_url ?? ""));
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(Buffer.from(image.bytes), {
    status: 200,
    headers: {
      "Content-Type": image.mime,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  if (!UUID.test(id)) return jsonError("Choose a profile.", 400);

  const role = (await getSql()`
    SELECT role::text AS role FROM profiles WHERE id = ${id}::uuid LIMIT 1
  `) as Array<{ role: string }>;
  if (role[0]?.role !== "member") return jsonError("That profile cannot be updated here.", 404);

  let bytes: Uint8Array;
  let uploadSeq = "";
  try {
    const form = await request.formData();
    uploadSeq = String(form.get("uploadSeq") ?? "");
    const file = form.get("photo");
    if (!(file instanceof File)) return jsonError("Choose a photo first.", 400);
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError("Could not read that photo.", 400);
  }

  const prepared = await prepareStoredImage(bytes);
  if (!prepared.ok) return jsonError(prepared.error, prepared.error.includes("too large") ? 413 : 400);
  const assessed = assessAvatarBytes(prepared.bytes);
  if (!assessed.ok) return jsonError(assessed.error, assessed.status);

  const seq = isUploadSeq(uploadSeq) ? uploadSeq : nextUploadSeq();
  try {
    const saved = await saveCustomerAvatar(id, assessed.kind, prepared.bytes, seq);
    if (!saved) return jsonError("Could not save that photo.", 503);
    if ("superseded" in saved) {
      const photoUrl = await currentStaffPhoto(id);
      return NextResponse.json({ ok: true, superseded: true, photoUrl });
    }
    return NextResponse.json({ ok: true, photoUrl: staffProfilePhotoUrl(id, seq) });
  } catch {
    return jsonError("Could not save that photo.", 503);
  }
}

async function currentStaffPhoto(id: string): Promise<string | null> {
  const rows = (await getSql()`
    SELECT
      (photo_url IS NOT NULL AND btrim(photo_url) <> '') AS has_photo,
      substring(photo_url from ';seq=([0-9]{10,16});') AS photo_seq,
      updated_at
    FROM profiles
    WHERE id = ${id}::uuid
    LIMIT 1
  `) as Array<{ has_photo: boolean; photo_seq: string | null; updated_at: string | Date | null }>;
  const row = rows[0];
  if (!row?.has_photo) return null;
  return staffProfilePhotoUrl(id, profilePhotoVersion({ seq: row.photo_seq, updatedAt: row.updated_at }));
}
