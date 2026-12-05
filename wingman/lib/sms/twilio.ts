/**
 * Twilio SMS client helpers (server-only).
 *
 * Uses the REST API via fetch — same pattern as Resend in lib/email/send.ts.
 * No `twilio` npm package required.
 *
 * Env (all required for live send):
 *   TWILIO_ACCOUNT_SID   — starts with AC…
 *   TWILIO_AUTH_TOKEN
 *   TWILIO_FROM_NUMBER   — E.164 Twilio number or Messaging-capable sender
 *
 * Missing env → soft fail (`not_configured`). Never throws into booking flows.
 */
import { isE164 } from "@/lib/sms/phone";

export type TwilioEnv = {
  accountSid: string;
  authToken: string;
  fromNumber: string;
};

export type TwilioEnvResult =
  | { ok: true; value: TwilioEnv }
  | { ok: false; missing: string[]; invalid: string | null };

export type TwilioVerifyResult =
  | { ok: true; accountStatus: string }
  | { ok: false; reason: "not_configured" | "invalid_from" | "auth_error" | "provider_error"; detail?: string; missing?: string[] };

type Env = Record<string, string | undefined>;

/** Presence + shape check. Never returns secret values. */
export function readTwilioEnv(env: Env = process.env): TwilioEnvResult {
  const missing: string[] = [];
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim() ?? "";
  const authToken = env.TWILIO_AUTH_TOKEN?.trim() ?? "";
  const fromNumber = env.TWILIO_FROM_NUMBER?.trim() ?? "";
  if (!accountSid) missing.push("TWILIO_ACCOUNT_SID");
  if (!authToken) missing.push("TWILIO_AUTH_TOKEN");
  if (!fromNumber) missing.push("TWILIO_FROM_NUMBER");
  if (missing.length) return { ok: false, missing, invalid: null };
  if (!accountSid.startsWith("AC")) {
    return { ok: false, missing: [], invalid: "TWILIO_ACCOUNT_SID must start with AC" };
  }
  if (!isE164(fromNumber)) {
    return { ok: false, missing: [], invalid: "TWILIO_FROM_NUMBER must be E.164 (e.g. +13055551234)" };
  }
  return { ok: true, value: { accountSid, authToken, fromNumber } };
}

export function twilioConfigured(env: Env = process.env): boolean {
  return readTwilioEnv(env).ok;
}

function basicAuth(sid: string, token: string): string {
  return Buffer.from(`${sid}:${token}`).toString("base64");
}

/**
 * Dry-run credential check: GET Account resource. Does not send SMS.
 * Safe for operator health checks — returns status labels only.
 */
export async function verifyTwilioAccount(env: Env = process.env): Promise<TwilioVerifyResult> {
  const parsed = readTwilioEnv(env);
  if (!parsed.ok) {
    if (parsed.invalid?.includes("FROM")) {
      return { ok: false, reason: "invalid_from", detail: parsed.invalid, missing: parsed.missing };
    }
    return { ok: false, reason: "not_configured", missing: parsed.missing, detail: parsed.invalid ?? undefined };
  }
  const { accountSid, authToken } = parsed.value;
  try {
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}.json`,
      {
        method: "GET",
        headers: { Authorization: `Basic ${basicAuth(accountSid, authToken)}` },
        cache: "no-store",
      },
    );
    const payload = (await response.json().catch(() => ({}))) as { status?: string; message?: string; code?: number };
    if (response.status === 401 || response.status === 403) {
      return { ok: false, reason: "auth_error", detail: "Twilio rejected Account SID or Auth Token" };
    }
    if (!response.ok) {
      const detail = [payload.code, payload.message].filter(Boolean).join(" ").slice(0, 180);
      return { ok: false, reason: "provider_error", detail: detail || `HTTP ${response.status}` };
    }
    return { ok: true, accountStatus: String(payload.status ?? "active") };
  } catch {
    return { ok: false, reason: "provider_error", detail: "Network error reaching Twilio" };
  }
}

/** Shared POST Messages helper used by sendTransactionalSms. */
export async function createTwilioMessage(input: {
  to: string;
  body: string;
  env?: Env;
}): Promise<
  | { sent: true; providerId: string }
  | { sent: false; reason: "not_configured" | "provider_error"; detail?: string }
> {
  const parsed = readTwilioEnv(input.env ?? process.env);
  if (!parsed.ok) {
    return {
      sent: false,
      reason: "not_configured",
      detail: parsed.invalid ?? (parsed.missing.length ? `missing ${parsed.missing.join(", ")}` : undefined),
    };
  }
  const { accountSid, authToken, fromNumber } = parsed.value;
  try {
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth(accountSid, authToken)}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          To: input.to,
          From: fromNumber,
          Body: input.body.slice(0, 1000),
        }),
      },
    );
    const payload = (await response.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (!response.ok || !payload.sid) {
      const detail = [payload.code, payload.message].filter(Boolean).join(" ").slice(0, 180);
      return { sent: false, reason: "provider_error", detail: detail || `HTTP ${response.status}` };
    }
    return { sent: true, providerId: payload.sid };
  } catch {
    return { sent: false, reason: "provider_error", detail: "Network error" };
  }
}
