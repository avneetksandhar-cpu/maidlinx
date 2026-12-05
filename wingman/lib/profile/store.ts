import type { PoolClient } from "pg";
import type { AuthUser } from "@/lib/auth/types";
import { getPool } from "@/lib/db";
import { dataUrlToBytes, toDataUrl, withDataUrlSeq, type StoredImageKind } from "@/lib/profile/avatar-bytes";
import { isUploadSeq, nextUploadSeq } from "@/lib/storage/photo-generation";
import { planProfileUpdate, type ProfileWrite } from "@/lib/profile/fields";
import { missingRequiredProfileFields, type RequiredProfileField } from "@/lib/profile/required";

export type CustomerProfile = {
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  city: string | null;
  dateOfBirth: string | null;
  photoUrl: string | null;
  pendingEmail: string | null;
  language: string | null;
  currency: string | null;
  memberSince: string | null;
  verified: boolean;
  profileComplete: boolean;
  missingFields: RequiredProfileField[];
};

const PROFILE_FIELDS = [
  "display_name",
  "first_name",
  "last_name",
  "phone",
  "city",
  "date_of_birth",
  "photo_url",
  "pending_email",
  "language_code",
  "currency_code",
  "email_verified_at",
  "updated_at",
  "created_at",
] as const;

let cachedColumns: Set<string> | null = null;

async function ensureColumns(client: PoolClient): Promise<Set<string>> {
  if (cachedColumns) return cachedColumns;
  const result = await client.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'profiles'`,
  );
  const columns = new Set(result.rows.map((row) => row.column_name));
  for (const column of ["first_name", "last_name", "phone", "city", "photo_url"] as const) {
    if (columns.has(column)) continue;
    await client.query("SAVEPOINT profile_col");
    try {
      await client.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ${column} text`);
      await client.query("RELEASE SAVEPOINT profile_col");
      columns.add(column);
    } catch {
      await client.query("ROLLBACK TO SAVEPOINT profile_col");
    }
  }
  if (!columns.has("date_of_birth")) {
    await client.query("SAVEPOINT profile_dob");
    try {
      await client.query("ALTER TABLE profiles ADD COLUMN IF NOT EXISTS date_of_birth date");
      await client.query("RELEASE SAVEPOINT profile_dob");
      columns.add("date_of_birth");
    } catch {
      await client.query("ROLLBACK TO SAVEPOINT profile_dob");
    }
  }
  cachedColumns = columns;
  return columns;
}

async function withProfile<T>(userId: string, fn: (client: PoolClient, columns: Set<string>) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const columns = await ensureColumns(client);
    const value = await fn(client, columns);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function text(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function dateOnly(value: unknown): string | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match?.[1] ?? null;
}

function withCompleteness(
  profile: Omit<CustomerProfile, "profileComplete" | "missingFields"> & { hasStoredPhoto: boolean },
): CustomerProfile {
  const { hasStoredPhoto, ...rest } = profile;
  const missingFields = missingRequiredProfileFields({
    ...rest,
    hasPhoto: hasStoredPhoto,
  });
  return {
    ...rest,
    profileComplete: missingFields.length === 0,
    missingFields,
  };
}

function photoHref(stored: string | null, updatedAt: string | null): string | null {
  if (!stored) return null;
  const version = updatedAt ? Date.parse(updatedAt) : Date.now();
  const stamp = Number.isFinite(version) ? version : Date.now();
  return `/api/account/avatar?v=${stamp}`;
}

async function memberSince(client: PoolClient, userId: string, profileCreated: string | null): Promise<string | null> {
  if (profileCreated) return profileCreated;
  const columns = await client.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'auth_users' AND column_name = 'created_at'`,
  );
  if (!columns.rows[0]) return null;
  const created = await client.query<{ created_at: string | null }>(
    `SELECT created_at FROM auth_users WHERE id = $1`,
    [userId],
  );
  return created.rows[0]?.created_at ?? null;
}

async function identityVerified(client: PoolClient, userId: string): Promise<boolean> {
  await client.query("SAVEPOINT identity_read");
  try {
    const row = await client.query<{
      identity_status: string | null;
      age_verified: boolean | null;
      provider: string | null;
      identity_fingerprint: string | null;
    }>(
      `SELECT identity_status, age_verified, provider, identity_fingerprint
       FROM identity_verifications
       WHERE user_id = $1 AND user_type = 'customer'
       LIMIT 1`,
      [userId],
    );
    await client.query("RELEASE SAVEPOINT identity_read");
    const record = row.rows[0];
    return record?.provider === "stripe"
      && record.identity_status === "verified"
      && record.age_verified === true
      && Boolean(record.identity_fingerprint);
  } catch {
    await client.query("ROLLBACK TO SAVEPOINT identity_read");
    return false;
  }
}

export async function readCustomerProfile(user: Pick<AuthUser, "id" | "email" | "displayName">): Promise<CustomerProfile> {
  return withProfile(user.id, async (client, columns) => {
    const selected = PROFILE_FIELDS.filter((column) => columns.has(column));
    const list = selected.length > 0 ? selected.map((column) => `p.${column}`).join(", ") : "p.id";
    const result = await client.query<Record<string, unknown>>(
      `SELECT ${list}
       FROM profiles p
       WHERE p.id = $1`,
      [user.id],
    );
    const row = result.rows[0] ?? {};
    const updatedAt = text(row.updated_at);
    const storedPhoto = text(row.photo_url);
    return withCompleteness({
      displayName: text(row.display_name) ?? user.displayName,
      firstName: text(row.first_name),
      lastName: text(row.last_name),
      email: user.email,
      phone: text(row.phone),
      city: text(row.city),
      dateOfBirth: dateOnly(row.date_of_birth),
      photoUrl: photoHref(storedPhoto, updatedAt),
      pendingEmail: text(row.pending_email),
      language: text(row.language_code),
      currency: text(row.currency_code),
      memberSince: await memberSince(client, user.id, text(row.created_at)),
      verified: await identityVerified(client, user.id),
      hasStoredPhoto: Boolean(storedPhoto),
    });
  });
}

export async function writeCustomerProfile(
  user: Pick<AuthUser, "id" | "email" | "displayName">,
  body: Record<string, unknown>,
): Promise<{ ok: true; profile: CustomerProfile } | { ok: false; error: string }> {
  return withProfile(user.id, async (client, columns) => {
    const planned = planProfileUpdate(body, columns);
    if (!planned.ok) return planned;
    const values: unknown[] = [user.id];
    const sets: string[] = [];
    for (const [column, value] of Object.entries(planned.write) as Array<[keyof ProfileWrite, string | null]>) {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    }
    if (columns.has("updated_at")) sets.push("updated_at = now()");
    const updated = await client.query(
      `UPDATE profiles SET ${sets.join(", ")} WHERE id = $1`,
      values,
    );
    if (updated.rowCount === 0) return { ok: false, error: "We couldn't find your profile." };
    const profile = await readInside(client, columns, user);
    return { ok: true, profile };
  });
}

async function readInside(
  client: PoolClient,
  columns: Set<string>,
  user: Pick<AuthUser, "id" | "email" | "displayName">,
): Promise<CustomerProfile> {
  const selected = PROFILE_FIELDS.filter((column) => columns.has(column));
  const list = selected.length > 0 ? selected.map((column) => `p.${column}`).join(", ") : "p.id";
  const result = await client.query<Record<string, unknown>>(
    `SELECT ${list} FROM profiles p WHERE p.id = $1`,
    [user.id],
  );
  const row = result.rows[0] ?? {};
  const updatedAt = text(row.updated_at);
  const storedPhoto = text(row.photo_url);
  return withCompleteness({
    displayName: text(row.display_name) ?? user.displayName,
    firstName: text(row.first_name),
    lastName: text(row.last_name),
    email: user.email,
    phone: text(row.phone),
    city: text(row.city),
    dateOfBirth: dateOnly(row.date_of_birth),
    photoUrl: photoHref(storedPhoto, updatedAt),
    pendingEmail: text(row.pending_email),
    language: text(row.language_code),
    currency: text(row.currency_code),
    memberSince: await memberSince(client, user.id, text(row.created_at)),
    verified: await identityVerified(client, user.id),
    hasStoredPhoto: Boolean(storedPhoto),
  });
}

export async function customerProfileIsComplete(userId: string): Promise<{
  complete: boolean;
  missingFields: RequiredProfileField[];
}> {
  return withProfile(userId, async (client, columns) => {
    const selected = ["display_name", "first_name", "last_name", "phone", "city", "date_of_birth", "photo_url"].filter(
      (column) => columns.has(column),
    );
    const list = selected.length > 0 ? selected.map((column) => column).join(", ") : "id";
    const result = await client.query<Record<string, unknown>>(
      `SELECT ${list} FROM profiles WHERE id = $1`,
      [userId],
    );
    const row = result.rows[0] ?? {};
    const missingFields = missingRequiredProfileFields({
      displayName: text(row.display_name),
      firstName: text(row.first_name),
      lastName: text(row.last_name),
      phone: text(row.phone),
      city: text(row.city),
      dateOfBirth: dateOnly(row.date_of_birth),
      hasPhoto: Boolean(text(row.photo_url)),
    });
    return { complete: missingFields.length === 0, missingFields };
  });
}

export async function saveCustomerAvatar(
  userId: string,
  kind: StoredImageKind,
  bytes: Uint8Array,
  seqInput?: string | null,
): Promise<{ photoUrl: string } | { superseded: true } | null> {
  const seq = seqInput && isUploadSeq(seqInput) ? seqInput : nextUploadSeq();
  const dataUrl = withDataUrlSeq(toDataUrl(kind, bytes), seq);
  return withProfile(userId, async (client, columns) => {
    if (!columns.has("photo_url")) return null;
    const touch = columns.has("updated_at") ? ", updated_at = now()" : "";
    // Predicate matches shouldCommitProfilePhoto: a legacy photo has no seq and may be replaced.
    const updated = await client.query<{ updated_at: string | Date | null }>(
      `UPDATE profiles SET photo_url = $2::text${touch}
       WHERE id = $1
         AND (
           substring(COALESCE(photo_url, '') from ';seq=([0-9]{10,16});') IS NULL
           OR substring(photo_url from ';seq=([0-9]{10,16});')::bigint <= $3::bigint
         )
       RETURNING ${columns.has("updated_at") ? "updated_at" : "id AS updated_at"}`,
      [userId, dataUrl, seq],
    );
    if ((updated.rowCount ?? 0) === 0) {
      const exists = await client.query(`SELECT 1 FROM profiles WHERE id = $1`, [userId]);
      if (!exists.rows[0]) return null;
      return { superseded: true };
    }
    const stamp = updated.rows[0]?.updated_at;
    const version = stamp instanceof Date ? stamp.getTime() : stamp ? Date.parse(String(stamp)) : Date.now();
    return { photoUrl: `/api/account/avatar?v=${Number.isFinite(version) ? version : Date.now()}` };
  });
}

export async function clearCustomerAvatar(userId: string): Promise<boolean> {
  return withProfile(userId, async (client, columns) => {
    if (!columns.has("photo_url")) return false;
    const touch = columns.has("updated_at") ? ", updated_at = now()" : "";
    const updated = await client.query(`UPDATE profiles SET photo_url = NULL${touch} WHERE id = $1`, [userId]);
    return (updated.rowCount ?? 0) > 0;
  });
}

export async function readCustomerAvatar(userId: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  return withProfile(userId, async (client, columns) => {
    if (!columns.has("photo_url")) return null;
    const result = await client.query<{ photo_url: string | null }>(
      `SELECT photo_url FROM profiles WHERE id = $1`,
      [userId],
    );
    const stored = result.rows[0]?.photo_url;
    if (!stored) return null;
    return dataUrlToBytes(stored);
  });
}
