import type { PoolClient } from "pg";
import type { AuthUser } from "@/lib/auth/types";
import { normalizeEmail, validateEmail } from "@/lib/auth/password";
import { withUserContext } from "@/lib/db";
import { writeAudit } from "@/lib/marketplace/audit";
import { ownerExemptionAllowed } from "@/lib/bookings/owner-exemption";
import {
  missingBookableGates,
  parseAvailabilityRecord,
  parseBackgroundRecord,
  parseFlagRecord,
  parseIdentityRecord,
  parsePassRecord,
} from "@/lib/operator/host-record";

export class HostAdminError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type Screening = {
  identity_verified: boolean;
  background_check_status: string;
  interview_status: string;
  training_status: string;
  agreement_signed: boolean;
  admin_approved: boolean;
  bookable: boolean;
};

async function ensureScreening(client: PoolClient, wingmanId: string): Promise<void> {
  await client.query(
    `INSERT INTO wingman_screening (wingman_id, bookable)
     VALUES ($1, false)
     ON CONFLICT (wingman_id) DO NOTHING`,
    [wingmanId],
  );
}

async function loadWingman(client: PoolClient, wingmanId: string) {
  const rows = await client.query<{ id: string; user_id: string | null; verification_status: string }>(
    `SELECT id, user_id, verification_status
     FROM wingmen
     WHERE id = $1 AND COALESCE(is_test_fixture, false) = false`,
    [wingmanId],
  );
  const row = rows.rows[0];
  if (!row?.user_id) throw new HostAdminError("That Wingman profile is not linked to an account.", 404);
  return row;
}

async function holdBookable(client: PoolClient, wingmanId: string, verificationStatus: string) {
  await client.query(`UPDATE wingman_screening SET bookable = false WHERE wingman_id = $1`, [wingmanId]);
  if (verificationStatus === "verified") {
    await client.query(
      `UPDATE wingmen SET verification_status = 'pending', updated_at = now() WHERE id = $1`,
      [wingmanId],
    );
  }
}

export async function createPendingWingman(actor: AuthUser, emailRaw: string, displayNameRaw: string) {
  const email = normalizeEmail(emailRaw);
  const emailError = validateEmail(email);
  if (emailError) throw new HostAdminError(emailError, 400);
  const displayName = displayNameRaw.trim().slice(0, 80);
  if (displayName.length < 2) throw new HostAdminError("Enter the name customers should see.", 400);

  return withUserContext(actor, async (client) => {
    const users = await client.query<{ id: string; role: string }>(
      `SELECT u.id, p.role
       FROM auth_users u
       JOIN profiles p ON p.id = u.id
       WHERE lower(u.email) = $1
       LIMIT 1`,
      [email],
    );
    const account = users.rows[0];
    if (!account) throw new HostAdminError("No account with that email.", 404);
    const existing = await client.query<{ id: string; verification_status: string }>(
      `SELECT id, verification_status FROM wingmen
       WHERE user_id = $1 AND COALESCE(is_test_fixture, false) = false
       LIMIT 1`,
      [account.id],
    );
    if (existing.rows[0]) {
      return {
        created: false,
        wingmanId: existing.rows[0].id,
        verificationStatus: existing.rows[0].verification_status,
        bookable: false,
        role: account.role,
      };
    }
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO wingmen (user_id, display_name, verification_status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [account.id, displayName],
    );
    const roleAfter = await client.query<{ role: string }>(`SELECT role FROM profiles WHERE id = $1`, [account.id]);
    await writeAudit(client, {
      actorId: actor.id,
      entityType: "wingman",
      entityId: inserted.rows[0].id,
      action: "create_pending_profile",
      toState: "pending",
      payload: { linkedUser: true, roleUnchanged: roleAfter.rows[0]?.role === account.role },
    });
    return {
      created: true,
      wingmanId: inserted.rows[0].id,
      verificationStatus: "pending",
      bookable: false,
      role: roleAfter.rows[0]?.role ?? account.role,
    };
  });
}

export async function recordHostCheck(actor: AuthUser, body: Record<string, unknown>) {
  const wingmanId = String(body.wingmanId ?? "");
  const check = String(body.check ?? "");
  if (!wingmanId) throw new HostAdminError("Choose a Wingman profile.", 400);

  return withUserContext(actor, async (client) => {
    const wingman = await loadWingman(client, wingmanId);
    await ensureScreening(client, wingmanId);

    if (check === "identity") {
      const parsed = parseIdentityRecord(body as { result?: string; reference?: string; ageConfirmed?: boolean });
      if (!parsed.ok) throw new HostAdminError(parsed.error, 400);
      await client.query(
        `INSERT INTO identity_verifications (
           user_id, user_type, provider, identity_status, age_verified, verified_at
         ) VALUES ($1, 'wingman', 'staff', $2, $3, CASE WHEN $2 = 'verified' THEN now() ELSE NULL END)
         ON CONFLICT (user_id, user_type) DO UPDATE SET
           provider = 'staff',
           identity_status = EXCLUDED.identity_status,
           age_verified = EXCLUDED.age_verified,
           verified_at = CASE WHEN EXCLUDED.identity_status = 'verified' THEN now() ELSE identity_verifications.verified_at END,
           updated_at = now()`,
        [wingman.user_id, parsed.result, parsed.ageVerified],
      );
      await client.query(`UPDATE wingman_screening SET identity_verified = $2 WHERE wingman_id = $1`, [
        wingmanId,
        parsed.result === "verified" && parsed.ageVerified,
      ]);
      if (parsed.result !== "verified") await holdBookable(client, wingmanId, wingman.verification_status);
      await writeAudit(client, {
        actorId: actor.id,
        entityType: "wingman",
        entityId: wingmanId,
        action: "record_identity",
        toState: parsed.result,
        payload: { reference: parsed.reference, ageVerified: parsed.ageVerified },
      });
      return { ok: true, check, result: parsed.result, bookable: false };
    }

    if (check === "background") {
      const parsed = parseBackgroundRecord(body as { result?: string; reference?: string });
      if (!parsed.ok) throw new HostAdminError(parsed.error, 400);
      await client.query(`UPDATE wingman_screening SET background_check_status = $2 WHERE wingman_id = $1`, [wingmanId, parsed.result]);
      if (parsed.result !== "clear") await holdBookable(client, wingmanId, wingman.verification_status);
      await writeAudit(client, {
        actorId: actor.id,
        entityType: "wingman",
        entityId: wingmanId,
        action: "record_background",
        toState: parsed.result,
        payload: { reference: parsed.reference },
      });
      return { ok: true, check, result: parsed.result, bookable: false };
    }

    if (check === "interview" || check === "training") {
      const parsed = parsePassRecord(check, body as { result?: string; reference?: string });
      if (!parsed.ok) throw new HostAdminError(parsed.error, 400);
      const column = check === "interview" ? "interview_status" : "training_status";
      await client.query(`UPDATE wingman_screening SET ${column} = $2 WHERE wingman_id = $1`, [wingmanId, parsed.result]);
      if (parsed.result !== "passed") await holdBookable(client, wingmanId, wingman.verification_status);
      await writeAudit(client, {
        actorId: actor.id,
        entityType: "wingman",
        entityId: wingmanId,
        action: `record_${check}`,
        toState: parsed.result,
        payload: { reference: parsed.reference },
      });
      return { ok: true, check, result: parsed.result, bookable: false };
    }

    if (check === "agreement" || check === "approval") {
      const parsed = parseFlagRecord(check, body as { accepted?: boolean; reference?: string });
      if (!parsed.ok) throw new HostAdminError(parsed.error, 400);
      const column = check === "agreement" ? "agreement_signed" : "admin_approved";
      await client.query(`UPDATE wingman_screening SET ${column} = $2 WHERE wingman_id = $1`, [wingmanId, parsed.accepted]);
      if (!parsed.accepted) await holdBookable(client, wingmanId, wingman.verification_status);
      await writeAudit(client, {
        actorId: actor.id,
        entityType: "wingman",
        entityId: wingmanId,
        action: `record_${check}`,
        toState: parsed.accepted ? "recorded" : "not_recorded",
        payload: { reference: parsed.reference },
      });
      return { ok: true, check, result: parsed.accepted, bookable: false };
    }

    if (check === "availability") {
      const parsed = parseAvailabilityRecord(body as { weekdays?: number[]; startMinute?: number; endMinute?: number });
      if (!parsed.ok) throw new HostAdminError(parsed.error, 400);
      await client.query(`DELETE FROM wingman_availability WHERE wingman_id = $1`, [wingmanId]);
      for (const day of parsed.weekdays) {
        await client.query(
          `INSERT INTO wingman_availability (wingman_id, weekday, start_minute, end_minute)
           VALUES ($1, $2, $3, $4)`,
          [wingmanId, day, parsed.startMinute, parsed.endMinute],
        );
      }
      await writeAudit(client, {
        actorId: actor.id,
        entityType: "wingman",
        entityId: wingmanId,
        action: "record_availability",
        toState: "scheduled",
        payload: { weekdays: parsed.weekdays, startMinute: parsed.startMinute, endMinute: parsed.endMinute },
      });
      return { ok: true, check, result: parsed.weekdays.length, bookable: false };
    }

    throw new HostAdminError("Choose which check to record.", 400);
  });
}

export async function enableWingmanBooking(actor: AuthUser, wingmanId: string) {
  if (!wingmanId) throw new HostAdminError("Choose a Wingman profile.", 400);
  return withUserContext(actor, async (client) => {
    const wingman = await loadWingman(client, wingmanId);
    const screening = await client.query<Screening>(
      `SELECT identity_verified, background_check_status, interview_status, training_status,
              agreement_signed, admin_approved, bookable
       FROM wingman_screening WHERE wingman_id = $1`,
      [wingmanId],
    );
    const row = screening.rows[0];
    const days = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM wingman_availability WHERE wingman_id = $1`,
      [wingmanId],
    );
    const missing = missingBookableGates({
      identityVerified: Boolean(row?.identity_verified),
      background: row?.background_check_status ?? null,
      interview: row?.interview_status ?? null,
      training: row?.training_status ?? null,
      agreement: Boolean(row?.agreement_signed),
      approval: Boolean(row?.admin_approved),
      availabilityDays: Number(days.rows[0]?.n ?? 0),
    });
    if (missing.length > 0) {
      throw new HostAdminError(`Still missing: ${missing.join(", ")}. Nothing was marked verified.`, 409);
    }
    await client.query(
      `UPDATE wingmen SET verification_status = 'verified', updated_at = now() WHERE id = $1`,
      [wingmanId],
    );
    await client.query(
      `UPDATE wingman_screening SET bookable = true, approved_at = now() WHERE wingman_id = $1`,
      [wingmanId],
    );
    await writeAudit(client, {
      actorId: actor.id,
      entityType: "wingman",
      entityId: wingmanId,
      action: "enable_booking",
      fromState: wingman.verification_status,
      toState: "verified",
      payload: { bookable: true },
    });
    return { ok: true, verificationStatus: "verified", bookable: true };
  });
}

export async function recordOwnerOperatedExemption(actor: AuthUser, wingmanId: string) {
  if (!wingmanId) throw new HostAdminError("Choose a Wingman profile.", 400);
  if (actor.role !== "owner" && actor.role !== "admin") {
    throw new HostAdminError("Only the owner can record this exemption.", 403);
  }
  return withUserContext(actor, async (client) => {
    const wingman = await loadWingman(client, wingmanId);
    const account = await client.query<{ email: string }>(`SELECT email FROM auth_users WHERE id = $1`, [wingman.user_id]);
    const email = account.rows[0]?.email?.toLowerCase() ?? "";
    if (!ownerExemptionAllowed(wingmanId, email)) {
      throw new HostAdminError("This exemption applies only to the confirmed sole Wingman profile and its account email.", 403);
    }
    await ensureScreening(client, wingmanId);
    await client.query(
      `UPDATE wingman_screening
       SET owner_operated = true, bookable = true
       WHERE wingman_id = $1`,
      [wingmanId],
    );
    await writeAudit(client, {
      actorId: actor.id,
      entityType: "wingman",
      entityId: wingmanId,
      action: "owner_operated_exemption",
      toState: "bookable",
      payload: {
        accountEmail: email,
        ownerOperated: true,
        bookable: true,
        screeningUnchanged: true,
        identityVerified: false,
        backgroundChecked: false,
      },
    });
    return {
      ok: true,
      email,
      wingmanId,
      ownerOperated: true,
      bookable: true,
      verificationStatus: wingman.verification_status,
    };
  });
}
