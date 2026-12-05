import { NextResponse } from "next/server";
import { readStripeEnv } from "@/lib/payments/env";

export const runtime = "nodejs";

export async function GET() {
  const env = readStripeEnv();
  if (!env.ok) {
    return NextResponse.json({
      configured: false,
      mode: null,
      error: env.error,
      blocker:
        "Stripe is not configured for this environment. Preview needs pk_test_ / sk_test_|rk_test_ / whsec_ with ENABLE_LIVE_PAYMENTS unset or false. Production live needs pk_live_ / sk_live_|rk_live_ / whsec_ with ENABLE_LIVE_PAYMENTS=true.",
    });
  }
  return NextResponse.json({
    configured: true,
    mode: env.value.mode,
    publishablePrefix: env.value.publishableKey.slice(0, 8),
  });
}
