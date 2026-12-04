import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { withUserContext } from "@/lib/db";
import { createPendingWingman, enableWingmanBooking, HostAdminError, recordHostCheck, recordOwnerOperatedExemption } from "@/lib/operator/host-admin";
import { isUploadSeq, nextUploadSeq } from "@/lib/storage/photo-generation";
import { deleteVenuePhotoObject, storeVersionedPhoto } from "@/lib/storage/venue-photo";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const rows = await withUserContext(user, (client) =>
    client.query(
      `SELECT w.id, w.user_id, w.display_name, w.photo_url, u.email AS account_email, w.verification_status, w.suspended_at, w.public_hidden,
              w.areas, w.languages, w.specialties, w.biography,
              s.identity_verified,
              i.identity_status,
              COALESCE(i.age_verified, false) AS age_verified,
              s.background_check_status,
              s.interview_status,
              s.training_status,
              s.agreement_signed,
              s.admin_approved,
              COALESCE(s.bookable, false) AS screening_bookable,
              COALESCE(s.owner_operated, false) AS owner_operated,
              (SELECT count(*)::int FROM wingman_availability a WHERE a.wingman_id = w.id) AS availability_days,
              (SELECT array_agg(a.weekday ORDER BY a.weekday) FROM wingman_availability a WHERE a.wingman_id = w.id) AS availability_weekdays,
              (SELECT min(a.start_minute) FROM wingman_availability a WHERE a.wingman_id = w.id) AS availability_start,
              (SELECT max(a.end_minute) FROM wingman_availability a WHERE a.wingman_id = w.id) AS availability_end,
              (SELECT count(*)::int FROM booking_requests r
                WHERE r.assigned_wingman_id = w.id
                  AND r.status IN ('paid', 'confirmed', 'in_progress')
                  AND r.starts_at >= now()) AS upcoming_bookings
       FROM wingmen w
       LEFT JOIN auth_users u ON u.id = w.user_id
       LEFT JOIN wingman_screening s ON s.wingman_id = w.id
       LEFT JOIN identity_verifications i ON i.user_id = w.user_id AND i.user_type = 'wingman'
       WHERE COALESCE(w.is_test_fixture, false) = false
       ORDER BY w.display_name, u.email`,
    ),
  );
  return NextResponse.json({
    wingmen: rows.rows,
    note: "Hiding or suspending does not verify anyone. Reactivating does not make them bookable.",
  });
}

export async function POST(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await request.formData();
    const wingmanId = String(form.get("wingmanId") ?? "");
    const file = form.get("photo");
    if (!/^[0-9a-f-]{36}$/i.test(wingmanId) || !(file instanceof File)) {
      return jsonError("Choose a profile and a photo.", 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (request.signal.aborted) return jsonError("Upload interrupted. The previous photo is unchanged.", 400);
    const uploadSeq = String(form.get("uploadSeq") ?? "");
    const seq = isUploadSeq(uploadSeq) ? uploadSeq : nextUploadSeq();
    const stored = await storeVersionedPhoto({ kind: "profiles", id: wingmanId, seq, bytes });
    if (!stored.ok) return jsonError(stored.error, 400);
    if (request.signal.aborted) {
      await deleteVenuePhotoObject({ photoUrl: stored.photoUrl });
      return jsonError("Upload interrupted. The previous photo is unchanged.", 400);
    }
    const applied = await withUserContext(user, async (client) => {
      const updated = await client.query(
        `UPDATE wingmen
         SET photo_url = $2::text, updated_at = now()
         WHERE id = $1::uuid
           AND COALESCE(is_test_fixture, false) = false
           AND (
             ($3::bigint IS NULL AND substring(COALESCE(photo_url, '') from '/([0-9]{10,16})\\.') IS NULL)
             OR (
               $3::bigint IS NOT NULL
               AND (
                 substring(COALESCE(photo_url, '') from '/([0-9]{10,16})\\.') IS NULL
                 OR substring(photo_url from '/([0-9]{10,16})\\.')::bigint <= $3::bigint
               )
             )
           )
         RETURNING photo_url`,
        [wingmanId, stored.photoUrl, seq],
      );
      return (updated.rowCount ?? 0) > 0;
    });
    if (!applied) {
      await deleteVenuePhotoObject({ photoUrl: stored.photoUrl });
      return NextResponse.json({ ok: true, superseded: true, photoUrl: null });
    }
    return NextResponse.json({ ok: true, photoUrl: stored.photoUrl });
  }
  let body: { wingmanId?: string; action?: string; reason?: string; email?: string; displayName?: string; check?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Invalid request.", 400);
  }
  const action = body.action ?? "";
  if (action === "create") {
    try {
      const result = await createPendingWingman(user, String(body.email ?? ""), String(body.displayName ?? ""));
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof HostAdminError) return jsonError(error.message, error.status);
      throw error;
    }
  }
  if (action === "record") {
    try {
      const result = await recordHostCheck(user, body as Record<string, unknown>);
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof HostAdminError) return jsonError(error.message, error.status);
      throw error;
    }
  }
  if (action === "owner_exemption") {
    try {
      const result = await recordOwnerOperatedExemption(user, String(body.wingmanId ?? ""));
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof HostAdminError) return jsonError(error.message, error.status);
      throw error;
    }
  }
  if (action === "enable_booking") {
    try {
      const result = await enableWingmanBooking(user, String(body.wingmanId ?? ""));
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof HostAdminError) return jsonError(error.message, error.status);
      throw error;
    }
  }
  const reason = String(body.reason ?? "").trim().slice(0, 400);
  if (!body.wingmanId || !["hide", "show", "suspend", "reactivate"].includes(action)) {
    return jsonError("Choose a Wingman and an action.", 400);
  }
  if (reason.length < 3) return jsonError("Add a reason.", 400);

  const updated = await withUserContext(user, async (client) => {
    const current = await client.query<{ verification_status: string; suspended_at: string | null; public_hidden: boolean }>(
      `SELECT verification_status, suspended_at, public_hidden FROM wingmen WHERE id = $1 AND COALESCE(is_test_fixture, false) = false`,
      [body.wingmanId],
    );
    const row = current.rows[0];
    if (!row) return null;
    if (action === "hide") {
      await client.query(`UPDATE wingmen SET public_hidden = true, updated_at = now() WHERE id = $1`, [body.wingmanId]);
    }
    if (action === "show") {
      await client.query(`UPDATE wingmen SET public_hidden = false, updated_at = now() WHERE id = $1`, [body.wingmanId]);
    }
    if (action === "suspend") {
      await client.query(`UPDATE wingmen SET suspended_at = now(), public_hidden = true, updated_at = now() WHERE id = $1`, [body.wingmanId]);
    }
    if (action === "reactivate") {
      await client.query(`UPDATE wingmen SET suspended_at = NULL, public_hidden = false, updated_at = now() WHERE id = $1`, [body.wingmanId]);
    }
    await client.query(
      `INSERT INTO audit_events (actor_id, entity_type, entity_id, action, from_state, to_state, payload)
       VALUES ($1, 'wingman', $2, $3, $4, $3, $5::jsonb)`,
      [user.id, body.wingmanId, action, row.verification_status, JSON.stringify({ reason })],
    );
    return row.verification_status;
  });
  if (!updated) return jsonError("Wingman not found.", 404);
  return NextResponse.json({
    ok: true,
    verificationStatus: updated,
    note: "This does not set verification or screening. Public listing still requires both.",
  });
}
