import { randomToken } from "@/lib/auth/crypto";
import { hashSessionToken } from "@/lib/auth/session";
import { RESET_MINUTES } from "@/lib/auth/access";
import { emailVerificationCopy, passwordResetCopy } from "@/lib/email/templates";
import { getSql } from "@/lib/neon";
import { sendAccountEmail, type MailResult } from "@/lib/email/send";

export type DeliveryStatus = "accepted" | "failed" | "not_configured";

export function deliveryStatus(result: MailResult): DeliveryStatus {
  if (result.sent) return "accepted";
  return result.reason === "not_configured" ? "not_configured" : "failed";
}

export async function rememberDelivery(input: {
  kind: string;
  dedupeKey: string;
  to: string;
  result: MailResult;
}): Promise<{ status: DeliveryStatus; messageId: string | null; duplicate: boolean }> {
  const status = deliveryStatus(input.result);
  const messageId = input.result.sent ? input.result.messageId : null;
  const sql = getSql();
  const inserted = (await sql`
    INSERT INTO email_deliveries (kind, dedupe_key, to_email, provider_message_id, status)
    VALUES (${input.kind}, ${input.dedupeKey}, ${input.to}, ${messageId}, ${status})
    ON CONFLICT (dedupe_key) DO UPDATE
      SET status = EXCLUDED.status, provider_message_id = EXCLUDED.provider_message_id
      WHERE email_deliveries.status <> 'accepted'
    RETURNING id
  `) as Array<{ id: string }>;
  return { status, messageId, duplicate: inserted.length === 0 };
}

export async function issueEmailVerification(userId: string, origin: string): Promise<MailResult> {
  const sql = getSql();
  const users = (await sql`SELECT email FROM auth_users WHERE id = ${userId}::uuid LIMIT 1`) as Array<{ email: string }>;
  const email = users[0]?.email;
  if (!email) return { sent: false, reason: "provider_error" };
  const token = randomToken();
  const tokenHash = await hashSessionToken(token);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await sql`UPDATE email_verification_tokens SET used_at = now() WHERE user_id = ${userId}::uuid AND used_at IS NULL`;
  await sql`
    INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
    VALUES (${userId}::uuid, ${tokenHash}, ${expiresAt})
  `;
  const url = `${origin}/auth/verify/confirm?token=${encodeURIComponent(token)}`;
  const copy = emailVerificationCopy({ url });
  const result = await sendAccountEmail({
    to: email,
    subject: "Verify your Wingman email",
    text: copy.text,
    html: copy.html,
  });
  await rememberDelivery({ kind: "email_verification", dedupeKey: `verify:${tokenHash}`, to: email, result });
  return result;
}

export async function confirmEmailVerification(token: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!token) return { ok: false, error: "This verification link is invalid or has expired." };
  const sql = getSql();
  const tokenHash = await hashSessionToken(token);
  const rows = (await sql`
    SELECT id, user_id, expires_at, used_at
    FROM email_verification_tokens
    WHERE token_hash = ${tokenHash}
    LIMIT 1
  `) as Array<{ id: string; user_id: string; expires_at: string; used_at: string | null }>;
  const row = rows[0];
  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: "This verification link is invalid or has expired." };
  }
  await sql`UPDATE profiles SET email_verified_at = now(), updated_at = now() WHERE id = ${row.user_id}::uuid`;
  await sql`UPDATE email_verification_tokens SET used_at = now() WHERE id = ${row.id}::uuid`;
  return { ok: true };
}

export function resetEmailCopy(
  origin: string,
  token: string,
  nextPath: string,
): { subject: string; text: string; html: string; url: string } {
  const url = `${origin}/auth/reset/confirm?token=${encodeURIComponent(token)}&next=${encodeURIComponent(nextPath)}`;
  const copy = passwordResetCopy({ url, minutes: RESET_MINUTES });
  return {
    subject: "Reset your Wingman password",
    url,
    text: copy.text,
    html: copy.html,
  };
}
