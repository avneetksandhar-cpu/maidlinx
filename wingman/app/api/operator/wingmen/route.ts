import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { writeAudit } from "@/lib/marketplace/audit";
import { normalizePhone, phoneError } from "@/lib/host/phone";
import { withUserContext } from "@/lib/db";
import { createPendingWingman, enableWingmanBooking, HostAdminError, recordHostCheck, recordOwnerOperatedExemption } from "@/lib/operator/host-admin";
import { isUploadSeq, nextUploadSeq, photoGeneration } from "@/lib/storage/photo-generation";
import { profilePhotoVersion } from "@/lib/profile/staff-photo";
import { deleteVenuePhotoObject, storeVersionedPhoto } from "@/lib/storage/venue-photo";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const rows = await withUserContext(user, (client) =>
    client.query(
      `SELECT w.id, w.user_id, w.display_name, w.photo_url, w.updated_at, u.email AS account_email, w.verification_status, w.suspended_at, w.public_hidden,
              w.areas, w.languages, w.specialties, w.biography,
              pr.phone AS account_phone, pr.first_name AS account_first_name, pr.last_name AS account_last_name,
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
       LEFT JOIN profiles pr ON pr.id = w.user_id
       LEFT JOIN wingman_screening s ON s.wingman_id = w.id
       LEFT JOIN identity_verifications i ON i.user_id = w.user_id AND i.user_type = 'wingman'
       WHERE COALESCE(w.is_test_fixture, false) = false
       ORDER BY w.display_name, u.email`,
    ),
  );
  return NextResponse.json({
    wingmen: rows.rows.map((row) => {
      const record = row as { photo_url?: string | null; updated_at?: string | Date | null };
      const stored = record.photo_url ? String(record.photo_url) : null;
      if (!stored || photoGeneration(stored)) return row;
      const version = profilePhotoVersion({ photoUrl: stored, updatedAt: record.updated_at ?? null });
      const join = stored.includes("?") ? "&" : "?";
      return { ...record, photo_url: `${stored}${join}v=${encodeURIComponent(version)}` };
    }),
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
  let body: {
    wingmanId?: string;
    action?: string;
    reason?: string;
    email?: string;
    displayName?: string;
    fullName?: string;
    biography?: string;
    phone?: string;
    contactEmail?: string;
    check?: string;
    expectedUpdatedAt?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Invalid request.", 400);
  }
  const action = body.action ?? "";
  if (action === "profile") {
    const wingmanId = String(body.wingmanId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(wingmanId)) return jsonError("Choose a Wingman.", 400);
    const displayName = String(body.displayName ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (displayName.length < 2) return jsonError("Display name is too short.", 400);
    const biography = String(body.biography ?? "").replace(/\s+/g, " ").trim().slice(0, 600);
    const fullName = String(body.fullName ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    const phoneInput = String(body.phone ?? "").trim();
    if (phoneInput) {
      const phoneErr = phoneError(phoneInput);
      if (phoneErr) return jsonError(phoneErr, 400);
    }
    const contactEmail = String(body.contactEmail ?? "").trim().toLowerCase();
    const expected = typeof body.expectedUpdatedAt === "string" && body.expectedUpdatedAt ? body.expectedUpdatedAt : null;
    try {
      const saved = await withUserContext(user, async (client) => {
        const current = await client.query<{ user_id: string | null; account_email: string | null; role: string | null }>(
          `SELECT w.user_id, u.email AS account_email, pr.role::text AS role
           FROM wingmen w
           LEFT JOIN auth_users u ON u.id = w.user_id
           LEFT JOIN profiles pr ON pr.id = w.user_id
           WHERE w.id = $1 AND COALESCE(w.is_test_fixture, false) = false`,
          [wingmanId],
        );
        const row = current.rows[0];
        if (!row) throw new Error("Wingman not found.");
        if (expected) {
          const gate = await client.query<{ same: boolean }>(
            `SELECT date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $2::timestamptz) AS same
             FROM wingmen WHERE id = $1`,
            [wingmanId, expected],
          );
          if (!gate.rows[0]?.same) {
            const conflict = new Error("This profile was saved somewhere else. Reload this page, then save again. Your entries are still in the form.");
            (conflict as Error & { status?: number }).status = 409;
            throw conflict;
          }
        }
        const updated = await client.query<{ updated_at: string | Date | null }>(
          `UPDATE wingmen SET display_name = $2, biography = $3, updated_at = now()
           WHERE id = $1
             AND ($4::timestamptz IS NULL OR date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $4::timestamptz))
           RETURNING updated_at`,
          [wingmanId, displayName, biography || null, expected],
        );
        if (!updated.rows[0]) {
          const exists = await client.query(`SELECT id FROM wingmen WHERE id = $1`, [wingmanId]);
          if (exists.rows[0] && expected) {
            const conflict = new Error("This profile was saved somewhere else. Reload this page, then save again. Your entries are still in the form.");
            (conflict as Error & { status?: number }).status = 409;
            throw conflict;
          }
          throw new Error("Wingman not found.");
        }
        if (row.user_id && row.role === "member") {
          const cols = await client.query<{ column_name: string }>(
            `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles'`,
          );
          const has = new Set(cols.rows.map((item) => item.column_name));
          const parts = fullName.split(" ").filter(Boolean);
          const sets = ["updated_at = now()"];
          const values: unknown[] = [row.user_id];
          if (has.has("first_name")) {
            values.push(parts[0] ?? null);
            sets.push(`first_name = $${values.length}`);
          }
          if (has.has("last_name")) {
            values.push(parts.slice(1).join(" ") || null);
            sets.push(`last_name = $${values.length}`);
          }
          if (has.has("phone")) {
            values.push(phoneInput ? normalizePhone(phoneInput) : null);
            sets.push(`phone = $${values.length}`);
          }
          if (sets.length > 1) {
            await client.query(`UPDATE profiles SET ${sets.join(", ")} WHERE id = $1 AND role = 'member'`, values);
          }
        }
        await writeAudit(client, {
          actorId: user.id,
          entityType: "wingman",
          entityId: wingmanId,
          action: "admin_profile",
          toState: "saved",
          payload: { result: "saved", accountId: row.user_id },
        });
        const stamp = updated.rows[0]?.updated_at;
        const updatedAt = stamp instanceof Date ? stamp.toISOString() : stamp ? new Date(String(stamp)).toISOString() : null;
        return { emailUnchanged: Boolean(contactEmail && contactEmail !== (row.account_email ?? "").toLowerCase()), updatedAt };
      });
      return NextResponse.json({ ok: true, emailUnchanged: saved.emailUnchanged, updatedAt: saved.updatedAt });
    } catch (error) {
      const status = error instanceof Error && (error as { status?: number }).status === 409 ? 409 : 400;
      return jsonError(error instanceof Error ? error.message : "That did not save.", status);
    }
  }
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
    await writeAudit(client, {
      actorId: user.id,
      entityType: "wingman",
      entityId: String(body.wingmanId),
      action,
      fromState: row.verification_status,
      toState: action,
      payload: { result: action, reason },
    });
    return row.verification_status;
  });
  if (!updated) return jsonError("Wingman not found.", 404);
  return NextResponse.json({
    ok: true,
    verificationStatus: updated,
    note: "This does not set verification or screening. Public listing still requires both.",
  });
}
