import { NextResponse } from "next/server";
import { isResponse, jsonError, requireSession } from "@/lib/api/http";
import {
  assessAvatarBytes,
  AVATAR_SOURCE_MAX_BYTES,
} from "@/lib/profile/avatar-bytes";
import { prepareStoredImage } from "@/lib/storage/prepare-image";
import { readCustomerAvatar, readCustomerProfile, saveCustomerAvatar } from "@/lib/profile/store";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireSession();
  if (isResponse(user)) return user;

  try {
    const avatar = await readCustomerAvatar(user.id);
    if (!avatar) return jsonError("No profile photo yet.", 404);
    return new NextResponse(Buffer.from(avatar.bytes), {
      status: 200,
      headers: {
        "Content-Type": avatar.mime,
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch {
    return jsonError("Could not load your photo.", 503);
  }
}

export async function POST(request: Request) {
  const user = await requireSession();
  if (isResponse(user)) return user;

  let bytes: Uint8Array;
  try {
    const form = await request.formData();
    const file = form.get("photo");
    if (!(file instanceof File)) return jsonError("Choose a photo first.", 400);
    if (file.size > AVATAR_SOURCE_MAX_BYTES) {
      return jsonError("That photo is too large. Crop it and try again.", 413);
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError("Could not read that photo.", 400);
  }

  const prepared = await prepareStoredImage(bytes);
  if (!prepared.ok) return jsonError(prepared.error, prepared.error.includes("too large") ? 413 : 400);
  bytes = prepared.bytes;

  const assessed = assessAvatarBytes(bytes);
  if (!assessed.ok) return jsonError(assessed.error, assessed.status);

  try {
    const saved = await saveCustomerAvatar(user.id, assessed.kind, bytes);
    if (!saved) return jsonError("Could not save your photo.", 503);
    if (!("photoUrl" in saved)) {
      const current = await readCustomerProfile(user);
      return NextResponse.json({ photoUrl: current.photoUrl, superseded: true });
    }
    return NextResponse.json({ photoUrl: saved.photoUrl });
  } catch {
    return jsonError("Could not save your photo.", 503);
  }
}

export async function DELETE() {
  const user = await requireSession();
  if (isResponse(user)) return user;
  return jsonError("A profile photo is required. Upload a new photo to replace it.", 400);
}
