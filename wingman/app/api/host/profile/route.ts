import { jsonError } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/server";
import { withUserContext } from "@/lib/db";
import { prepareStoredImage } from "@/lib/storage/prepare-image";
import { ownsProfile, parseWingmanEditor } from "@/lib/marketplace/host-editor";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const PHOTO_KINDS = ["profile_photo", "lifestyle"] as const;

async function ownWingman(user: { id: string; role: "member" | "partner" | "admin" | "owner" }) {
  return withUserContext(user, async (client) => {
    const rows = await client.query<{
      id: string;
      user_id: string;
      display_name: string;
      biography: string | null;
      languages: string[] | null;
      specialties: string[] | null;
      areas: string[] | null;
      verification_status: string;
      photo_url: string | null;
    }>(
      `SELECT id, user_id, display_name, biography, languages, specialties, areas, verification_status, photo_url
       FROM wingmen
       WHERE user_id = $1
         AND COALESCE(is_test_fixture, false) = false
       LIMIT 1`,
      [user.id],
    );
    return rows.rows[0] ?? null;
  });
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return jsonError("Sign in first.", 401);
  const wingman = await ownWingman(user);
  if (!wingman) return jsonError("This account has no Wingman profile.", 404);
  const extra = await withUserContext(user, async (client) => {
    const city = await client.query<{ city: string | null; region: string | null }>(`SELECT city, region FROM profiles WHERE id = $1`, [user.id]);
    const photos = await client.query<{ id: string; kind: string }>(
      `SELECT id, kind FROM wingman_private_documents
       WHERE user_id = $1 AND kind IN ('profile_photo', 'lifestyle') AND content_base64 IS NOT NULL
       ORDER BY created_at DESC`,
      [user.id],
    );
    const agreement = await client.query(
      `SELECT 1 FROM audit_events
       WHERE actor_id = $1 AND entity_id = $2 AND action = 'submitted' AND to_state = 'submitted'
       LIMIT 1`,
      [user.id, wingman.id],
    );
    const availability = await client.query<{ weekday: number; start_minute: number; end_minute: number }>(
      `SELECT weekday, start_minute, end_minute
       FROM wingman_availability
       WHERE wingman_id = $1
       ORDER BY weekday`,
      [wingman.id],
    );
    return {
      city: city.rows[0]?.city ?? "",
      state: city.rows[0]?.region ?? "",
      photos: photos.rows,
      agreementSubmitted: agreement.rows.length > 0,
      availability: availability.rows,
    };
  });
  return NextResponse.json({
    displayName: wingman.display_name,
    biography: wingman.biography ?? "",
    languages: wingman.languages ?? [],
    specialties: wingman.specialties ?? [],
    areas: wingman.areas ?? [],
    city: extra.city ?? "",
    state: extra.state ?? "",
    photos: extra.photos,
    availability: extra.availability.map((row) => ({
      weekday: row.weekday,
      startMinute: row.start_minute,
      endMinute: row.end_minute,
    })),
    agreementSubmitted: extra.agreementSubmitted,
    verified: false,
    bookable: false,
  });
}

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Sign in first.", 401);
  let body: { displayName?: string; biography?: string; languages?: string | string[]; specialties?: string | string[]; city?: string; state?: string; region?: string; areas?: string | string[] };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Invalid request.", 400);
  }
  const parsed = parseWingmanEditor(body);
  if (!parsed.ok) return jsonError(parsed.error, 400);
  const wingman = await ownWingman(user);
  if (!wingman || !ownsProfile(user.id, wingman.user_id)) return jsonError("This account has no Wingman profile.", 404);
  await withUserContext(user, async (client) => {
    await client.query(
      `UPDATE wingmen
       SET display_name = $2, biography = $3, languages = $4, specialties = $5, areas = $6, updated_at = now()
       WHERE id = $1 AND user_id = $7`,
      [wingman.id, parsed.displayName, parsed.biography, parsed.languages, parsed.specialties, parsed.areas, user.id],
    );
    await client.query(`UPDATE profiles SET city = $2, region = $3, updated_at = now() WHERE id = $1`, [user.id, parsed.city || null, parsed.state || null]);
  });
  return NextResponse.json({ ok: true, bookable: false, verified: false });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Sign in first.", 401);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Invalid request.", 400);
  }
  const file = form.get("photo");
  if (!(file instanceof File)) return jsonError("Add a profile photo. Do not upload an ID.", 400);
  const requested = String(form.get("kind") ?? "profile_photo");
  const kind = (PHOTO_KINDS as readonly string[]).includes(requested) ? requested : null;
  if (!kind) return jsonError("Choose a profile photo. Do not upload an ID.", 400);
  const raw = new Uint8Array(await file.arrayBuffer());
  const prepared = await prepareStoredImage(raw);
  if (!prepared.ok) return jsonError(prepared.error, 400);
  const bytes = prepared.bytes;
  const extension = prepared.extension;
  const wingman = await ownWingman(user);
  if (!wingman || !ownsProfile(user.id, wingman.user_id)) return jsonError("This account has no Wingman profile.", 404);
  const replaceId = String(form.get("replace") ?? "");
  const stored = await withUserContext(user, async (client) => {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO wingman_private_documents (user_id, kind, extension, content_base64)
       VALUES ($1::uuid, $2::text, $3::text, $4::text)
       RETURNING id`,
      [user.id, kind, extension, Buffer.from(bytes).toString("base64")],
    );
    const id = inserted.rows[0]?.id;
    if (!id) return null;
    if (replaceId && /^[0-9a-f-]{36}$/i.test(replaceId)) {
      await client.query(
        `DELETE FROM wingman_private_documents
         WHERE id = $1 AND user_id = $2 AND kind IN ('profile_photo', 'lifestyle')`,
        [replaceId, user.id],
      );
    }
    if (kind === "profile_photo") {
      await client.query(
        `UPDATE wingmen SET photo_url = $2::text, updated_at = now() WHERE id = $1::uuid AND user_id = $3::uuid`,
        [wingman.id, `/api/host/photos/${user.id}`, user.id],
      );
    }
    return id;
  });
  if (!stored) return jsonError("We couldn't save that photo.", 500);
  return NextResponse.json({ ok: true, id: stored, bookable: false, verified: false });
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Sign in first.", 401);
  const photoId = new URL(request.url).searchParams.get("photo") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return jsonError("Choose a photo to remove.", 400);
  const wingman = await ownWingman(user);
  if (!wingman || !ownsProfile(user.id, wingman.user_id)) return jsonError("This account has no Wingman profile.", 404);
  await withUserContext(user, async (client) => {
    await client.query(
      `DELETE FROM wingman_private_documents
       WHERE id = $1 AND user_id = $2 AND kind IN ('profile_photo', 'lifestyle')`,
      [photoId, user.id],
    );
    const left = await client.query(
      `SELECT 1 FROM wingman_private_documents
       WHERE user_id = $1 AND kind = 'profile_photo' AND content_base64 IS NOT NULL LIMIT 1`,
      [user.id],
    );
    if (left.rows.length === 0) {
      await client.query(`UPDATE wingmen SET photo_url = NULL, updated_at = now() WHERE id = $1 AND user_id = $2`, [wingman.id, user.id]);
    }
  });
  return NextResponse.json({ ok: true, bookable: false, verified: false });
}
