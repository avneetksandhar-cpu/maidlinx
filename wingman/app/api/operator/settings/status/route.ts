import { NextResponse } from "next/server";
import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { integrationStatus } from "@/lib/admin/settings-status";
import { verifyTwilioAccount } from "@/lib/sms/twilio";

export const runtime = "nodejs";

/** Environment presence only. No secret values are ever returned. */
export async function GET() {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  return NextResponse.json({ integrations: integrationStatus() });
}

/**
 * POST { action: "verify_sms" } — dry-run Twilio Account auth check (no SMS sent).
 * Returns ok/reason labels only; never returns tokens or SIDs.
 */
export async function POST(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  let body: { action?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Invalid request.", 400);
  }
  if (body.action !== "verify_sms") return jsonError("Unknown action.", 400);

  const presence = integrationStatus().sms;
  if (!presence.configured) {
    return NextResponse.json({
      ok: false,
      action: "verify_sms",
      reason: presence.invalid ? "invalid_from" : "not_configured",
      missing: presence.missing,
      invalid: presence.invalid,
      detail: "Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER (E.164). See ops/TWILIO_SETUP.md.",
    });
  }

  const result = await verifyTwilioAccount();
  if (result.ok) {
    return NextResponse.json({
      ok: true,
      action: "verify_sms",
      accountStatus: result.accountStatus,
      detail: "Twilio credentials accepted. Send a real SMS via a consented booking or retry a failed notification_deliveries SMS row.",
    });
  }
  return NextResponse.json({
    ok: false,
    action: "verify_sms",
    reason: result.reason,
    missing: result.missing ?? [],
    detail: result.detail ?? null,
  });
}
