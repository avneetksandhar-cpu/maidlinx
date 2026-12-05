import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { normalizePhone, phoneError } from "@/lib/host/phone";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";
import { hashPassword, normalizeEmail, validateEmail, validatePassword } from "@/lib/auth/password";
import { isProductAdmin } from "@/lib/auth/permissions";
import { withUserContext } from "@/lib/db";
import { writeAudit } from "@/lib/marketplace/audit";
import { getSql } from "@/lib/neon";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const SAFE_CREATE_SUFFIXES = ["@wingman.test", "@example.com", "@wingman.local"];

function allowCreateEmail(email: string): boolean {
  return SAFE_CREATE_SUFFIXES.some((suffix) => email.endsWith(suffix));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function photoFor(row: { id: string; has_photo?: boolean | null; photo_seq?: string | null; updated_at?: string | null }) {
  if (row.has_photo !== true) return null;
  return staffProfilePhotoUrl(row.id, profilePhotoVersion({ seq: row.photo_seq, updatedAt: row.updated_at }));
}

function stamp(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return null;
}

function conflict(message: string) {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 409;
  return error;
}

export async function GET(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const id = url.searchParams.get("id")?.trim() ?? "";
  const statusParam = url.searchParams.get("status") ?? "";
  const status = statusParam === "active" || statusParam === "suspended" ? statusParam : "";
  const pageRaw = Number(url.searchParams.get("page") ?? "1");
  const sizeRaw = Number(url.searchParams.get("pageSize") ?? "100");
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1;
  const pageSize = Number.isFinite(sizeRaw) ? Math.min(100, Math.max(1, Math.floor(sizeRaw))) : 100;
  const offset = (page - 1) * pageSize;
  const sql = getSql();
  if (id) {
    if (!UUID_RE.test(id)) return jsonError("That profile was not found.", 404);
    try {
      const rows = (await sql`
        SELECT p.id::text, p.display_name, p.first_name, p.last_name, a.email, p.approval_status::text AS approval_status,
               p.role::text AS role, p.updated_at, p.created_at, p.phone, p.region,
               (p.photo_url IS NOT NULL AND btrim(p.photo_url) <> '') AS has_photo,
               substring(p.photo_url from ';seq=([0-9]{10,16});') AS photo_seq
        FROM profiles p
        JOIN auth_users a ON a.id = p.id
        WHERE p.id = ${id}::uuid AND p.role = 'member'
        LIMIT 1
      `) as Array<UserRowDb & { first_name?: string | null; last_name?: string | null }>;
      const row = rows[0];
      if (!row) return jsonError("That profile was not found.", 404);
      const bookings = (await sql`
        SELECT r.id::text, COALESCE(e.name, NULLIF(r.occasion, ''), 'Booking') AS event_name,
               r.starts_at, r.status::text AS status,
               r.assigned_wingman_id::text AS wingman_id,
               w.display_name AS wingman_name
        FROM booking_requests r
        LEFT JOIN events e ON e.id = r.event_id
        LEFT JOIN wingmen w ON w.id = r.assigned_wingman_id
        WHERE r.customer_id = ${id}::uuid
        ORDER BY r.starts_at DESC NULLS LAST
        LIMIT 24
      `) as Array<{ id: string; event_name: string; starts_at: string | null; status: string; wingman_id: string | null; wingman_name: string | null }>;
      let support: Array<{ id: string; subject: string; status: string }> = [];
      try {
        support = (await sql`
          SELECT id::text, subject, status
          FROM support_cases
          WHERE opened_by = ${id}::uuid
          ORDER BY updated_at DESC
          LIMIT 8
        `) as Array<{ id: string; subject: string; status: string }>;
      } catch {
        support = [];
      }
      const fullName = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
      let bio: string | null = null;
      let bioSupported = false;
      try {
        const bioRows = (await sql`SELECT biography FROM profiles WHERE id = ${id}::uuid LIMIT 1`) as Array<{ biography: string | null }>;
        bioSupported = true;
        bio = bioRows[0]?.biography ?? null;
      } catch {
        try {
          const bioRows = (await sql`SELECT bio FROM profiles WHERE id = ${id}::uuid LIMIT 1`) as Array<{ bio: string | null }>;
          bioSupported = true;
          bio = bioRows[0]?.bio ?? null;
        } catch {
          bioSupported = false;
        }
      }
      return NextResponse.json({
        user: {
          id: row.id,
          name: fullName || (row.display_name ?? "").trim() || "Customer",
          displayName: row.display_name,
          fullName,
          firstName: row.first_name ?? null,
          lastName: row.last_name ?? null,
          email: row.email,
          status: row.approval_status === "suspended" ? "Suspended" : "Active",
          approvalStatus: row.approval_status,
          role: row.role,
          phone: row.phone ?? null,
          city: row.region ?? null,
          bio,
          bioSupported,
          updatedAt: stamp(row.updated_at),
          photoUrl: photoFor(row),
          bookings,
          support,
        },
      });
    } catch {
      return jsonError("That profile was not found.", 404);
    }
  }
  type UserRowDb = {
    id: string;
    display_name: string | null;
    email: string;
    approval_status: string | null;
    role: string;
    updated_at: string;
    created_at?: string | null;
    phone?: string | null;
    region?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    upcoming_bookings?: number | null;
    has_photo?: boolean | null;
    photo_seq?: string | null;
  };
  const like = "%" + q + "%";
  let rows: UserRowDb[];
  let total = 0;
  try {
    const counted = (await sql`
      SELECT count(*)::int AS n
      FROM profiles p
      JOIN auth_users a ON a.id = p.id
      WHERE p.role = 'member'
        AND (
          ${q} = ''
          OR lower(COALESCE(p.display_name, '')) LIKE ${like}
          OR lower(a.email) LIKE ${like}
          OR lower(COALESCE(p.phone, '')) LIKE ${like}
          OR lower(trim(concat(COALESCE(p.first_name, ''), ' ', COALESCE(p.last_name, '')))) LIKE ${like}
        )
        AND (
          ${status} = ''
          OR (${status} = 'active' AND p.approval_status IS DISTINCT FROM 'suspended')
          OR (${status} = 'suspended' AND p.approval_status = 'suspended')
        )
    `) as Array<{ n: number }>;
    total = counted[0]?.n ?? 0;
    rows = (await sql`
      SELECT p.id::text, p.display_name, p.first_name, p.last_name, a.email, p.approval_status::text AS approval_status,
             p.role::text AS role, p.updated_at, p.created_at, p.phone, p.region,
             (
               SELECT count(*)::int FROM booking_requests r
               WHERE r.customer_id = p.id
                 AND COALESCE(r.is_test_fixture, false) = false
                 AND r.starts_at > now()
                 AND r.status::text NOT IN ('draft', 'cancelled', 'refunded', 'completed')
             ) AS upcoming_bookings,
             (p.photo_url IS NOT NULL AND btrim(p.photo_url) <> '') AS has_photo,
             substring(p.photo_url from ';seq=([0-9]{10,16});') AS photo_seq
      FROM profiles p
      JOIN auth_users a ON a.id = p.id
      WHERE p.role = 'member'
        AND (
          ${q} = ''
          OR lower(COALESCE(p.display_name, '')) LIKE ${like}
          OR lower(a.email) LIKE ${like}
          OR lower(COALESCE(p.phone, '')) LIKE ${like}
          OR lower(trim(concat(COALESCE(p.first_name, ''), ' ', COALESCE(p.last_name, '')))) LIKE ${like}
        )
        AND (
          ${status} = ''
          OR (${status} = 'active' AND p.approval_status IS DISTINCT FROM 'suspended')
          OR (${status} = 'suspended' AND p.approval_status = 'suspended')
        )
      ORDER BY p.updated_at DESC NULLS LAST
      LIMIT ${pageSize} OFFSET ${offset}
    `) as UserRowDb[];
  } catch {
    // Databases missing the optional phone/region columns still get the core list.
    const counted = (await sql`
      SELECT count(*)::int AS n
      FROM profiles p
      JOIN auth_users a ON a.id = p.id
      WHERE p.role = 'member'
        AND (
          ${q} = ''
          OR lower(COALESCE(p.display_name, '')) LIKE ${like}
          OR lower(a.email) LIKE ${like}
        )
        AND (
          ${status} = ''
          OR (${status} = 'active' AND p.approval_status IS DISTINCT FROM 'suspended')
          OR (${status} = 'suspended' AND p.approval_status = 'suspended')
        )
    `) as Array<{ n: number }>;
    total = counted[0]?.n ?? 0;
    rows = (await sql`
      SELECT p.id::text, p.display_name, a.email, p.approval_status::text AS approval_status,
             p.role::text AS role, p.updated_at, p.created_at
      FROM profiles p
      JOIN auth_users a ON a.id = p.id
      WHERE p.role = 'member'
        AND (
          ${q} = ''
          OR lower(COALESCE(p.display_name, '')) LIKE ${like}
          OR lower(a.email) LIKE ${like}
        )
        AND (
          ${status} = ''
          OR (${status} = 'active' AND p.approval_status IS DISTINCT FROM 'suspended')
          OR (${status} = 'suspended' AND p.approval_status = 'suspended')
        )
      ORDER BY p.updated_at DESC NULLS LAST
      LIMIT ${pageSize} OFFSET ${offset}
    `) as UserRowDb[];
  }

  return NextResponse.json({
    users: rows.map((row) => {
      const fullName = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
      return {
      id: row.id,
      name: fullName || (row.display_name ?? "").trim() || "Customer",
      fullName,
      displayName: row.display_name,
      email: row.email,
      status: row.approval_status === "suspended" ? "Suspended" : "Active",
      approvalStatus: row.approval_status,
      role: row.role,
      updatedAt: row.updated_at,
      createdAt: row.created_at ?? null,
      phone: row.phone ?? null,
      city: row.region ?? null,
      upcomingBookings: row.upcoming_bookings ?? null,
      photoUrl: photoFor(row),
    };
    }),
    total,
    page,
    pageSize,
  });
}

export async function POST(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;

  let body: {
    action?: string;
    userId?: string;
    displayName?: string;
    fullName?: string;
    phone?: string;
    bio?: string;
    contactEmail?: string;
    email?: string;
    password?: string;
    reason?: string;
    expectedUpdatedAt?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Invalid request.", 400);
  }

  const action = body.action ?? "update";
  const reason = String(body.reason ?? "").trim();

  if (action === "create") {
    if (!isProductAdmin(user)) return jsonError("Only Wingman admins can create users.", 403);
    const email = normalizeEmail(body.email ?? "");
    const password = body.password ?? "";
    const displayName = String(body.displayName ?? "").trim().slice(0, 80);
    const emailError = validateEmail(email);
    if (emailError) return jsonError(emailError, 400);
    if (!allowCreateEmail(email)) {
      return jsonError("Admin user create is limited to @wingman.test / @example.com / @wingman.local accounts.", 400);
    }
    const passwordError = validatePassword(password);
    if (passwordError) return jsonError(passwordError, 400);
    if (displayName.length < 2) return jsonError("Add a display name.", 400);

    const sql = getSql();
    const existing = (await sql`SELECT id FROM auth_users WHERE email = ${email} LIMIT 1`) as Array<{ id: string }>;
    if (existing[0]) return jsonError("An account with that email already exists.", 409);
    const passwordHash = hashPassword(password);
    const created = (await sql`
      SELECT signup_user(${email}, ${passwordHash}, ${displayName}) AS id
    `) as Array<{ id: string }>;
    const id = created[0]?.id;
    if (!id) return jsonError("Could not create account.", 500);
    await withUserContext(user, async (client) => {
      await writeAudit(client, {
        actorId: user.id,
        entityType: "user",
        entityId: id,
        action: "admin_create_user",
        toState: "created",
        payload: { email },
      });
    });
    return NextResponse.json({ ok: true, id });
  }

  if (!body.userId) return jsonError("Choose a user.", 400);
  if (body.userId === user.id) return jsonError("You cannot change your own account here.", 400);
  if ((action === "suspend" || action === "unsuspend" || action === "delete") && reason.length < 3) {
    return jsonError("Add a reason (at least 3 characters).", 400);
  }

  let emailUnchanged = false;
  let savedAt: string | null = null;
  try {
    await withUserContext(user, async (client) => {
      if (action === "update") {
        const displayName = String(body.displayName ?? "").trim().slice(0, 80);
        if (displayName.length < 2) throw new Error("Display name is too short.");
        const fullName = "fullName" in body ? String(body.fullName ?? "").replace(/\s+/g, " ").trim().slice(0, 120) : null;
        const phoneInput = "phone" in body ? String(body.phone ?? "").trim() : null;
        const bioInput = "bio" in body ? String(body.bio ?? "").replace(/\s+/g, " ").trim().slice(0, 600) : null;
        const contactEmail = "contactEmail" in body ? String(body.contactEmail ?? "").trim().toLowerCase() : null;
        if (phoneInput) {
          const phoneErr = phoneError(phoneInput);
          if (phoneErr) throw new Error(phoneErr);
        }
        const cols = await client.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles'`,
        );
        const has = new Set(cols.rows.map((row) => row.column_name));
        const bioColumn = has.has("biography") ? "biography" : has.has("bio") ? "bio" : "";
        if (bioInput && !bioColumn) {
          throw new Error("Customer profiles don't store a bio. Clear Bio to save the other details.");
        }
        const guarded = await client.query<{ role: string }>(`SELECT role::text AS role FROM profiles WHERE id = $1`, [body.userId]);
        const targetRole = guarded.rows[0]?.role;
        if (!targetRole) throw new Error("That member account was not found.");
        if (targetRole !== "member") {
          const denied = new Error("That account cannot be edited here.");
          (denied as Error & { status?: number }).status = 403;
          throw denied;
        }
        const sets = ["display_name = $2", "updated_at = now()"];
        const values: unknown[] = [body.userId, displayName];
        if (fullName !== null && has.has("first_name") && has.has("last_name")) {
          const parts = fullName.split(" ").filter(Boolean);
          values.push(parts[0] ?? null);
          sets.push(`first_name = $${values.length}`);
          values.push(parts.slice(1).join(" ") || null);
          sets.push(`last_name = $${values.length}`);
        }
        if (phoneInput !== null && has.has("phone")) {
          values.push(phoneInput ? normalizePhone(phoneInput) : null);
          sets.push(`phone = $${values.length}`);
        }
        if (bioInput !== null && bioColumn) {
          values.push(bioInput || null);
          sets.push(`${bioColumn} = $${values.length}`);
        }
        if (contactEmail) {
          const current = await client.query<{ email: string }>(`SELECT email FROM auth_users WHERE id = $1`, [body.userId]);
          if (contactEmail !== (current.rows[0]?.email ?? "").toLowerCase()) emailUnchanged = true;
        }
        const expected = typeof body.expectedUpdatedAt === "string" && body.expectedUpdatedAt ? body.expectedUpdatedAt : null;
        values.push(expected);
        const expectedIndex = values.length;
        const updated = await client.query<{ id: string; updated_at: string | Date | null }>(
          `UPDATE profiles SET ${sets.join(", ")}
           WHERE id = $1 AND role = 'member'
             AND ($${expectedIndex}::timestamptz IS NULL OR date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $${expectedIndex}::timestamptz))
           RETURNING id, updated_at`,
          values,
        );
        if (!updated.rows[0]) {
          const exists = await client.query(`SELECT id FROM profiles WHERE id = $1 AND role = 'member'`, [body.userId]);
          if (exists.rows[0] && expected) {
            throw conflict("This profile was saved somewhere else. Reload this page, then save again. Your entries are still in the form.");
          }
          throw new Error("That member account was not found.");
        }
        savedAt = stamp(updated.rows[0].updated_at);
      } else if (action === "suspend" || action === "delete") {
        const updated = await client.query(
          `UPDATE profiles
           SET approval_status = 'suspended'::approval_status, updated_at = now()
           WHERE id = $1 AND role = 'member'
           RETURNING id`,
          [body.userId],
        );
        if (!updated.rows[0]) throw new Error("That member account was not found.");
      } else if (action === "unsuspend") {
        const updated = await client.query(
          `UPDATE profiles
           SET approval_status = 'unverified'::approval_status, updated_at = now()
           WHERE id = $1 AND role = 'member'
           RETURNING id`,
          [body.userId],
        );
        if (!updated.rows[0]) throw new Error("That member account was not found.");
      } else {
        throw new Error("Unknown user action.");
      }
      await writeAudit(client, {
        actorId: user.id,
        entityType: "user",
        entityId: body.userId!,
        action: `admin_${action}`,
        toState: action,
        payload: { reason: reason || null, result: action === "update" ? "saved" : action, accountId: body.userId },
      });
    });
  } catch (error) {
    const tagged = error instanceof Error ? (error as { status?: number }).status : undefined;
    const status = tagged === 409 || tagged === 403 ? tagged : 400;
    return jsonError(error instanceof Error ? error.message : "That action did not save.", status);
  }

  return NextResponse.json({ ok: true, emailUnchanged, updatedAt: savedAt });
}
