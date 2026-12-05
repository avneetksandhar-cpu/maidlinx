import { NextResponse } from "next/server";
import { isResponse, jsonError, requireSession } from "@/lib/api/http";
import { resumeBookingCheckout } from "@/lib/orders/resume-checkout";
import { readStripeEnv } from "@/lib/payments/env";

export const runtime = "nodejs";

/**
 * Pay Now / resume checkout for an unpaid booking.
 * Body: { requestId } — quote is resolved server-side.
 * Optional quoteId kept for older clients; server still recalculates amounts.
 * Never marks paid — Stripe webhook only when payment_status=paid.
 */
export async function POST(request: Request) {
  const user = await requireSession();
  if (isResponse(user)) return user;

  let body: { requestId?: string; quoteId?: string; amountCents?: number; returnFlow?: string };
  try {
    body = (await request.json()) as { requestId?: string; quoteId?: string; amountCents?: number };
  } catch {
    return jsonError("Invalid request.", 400);
  }
  if (!body.requestId) return jsonError("requestId is required.", 400);

  const env = readStripeEnv();
  if (!env.ok) {
    return NextResponse.json(
      {
        error: "Payment is not available right now.",
        configured: false,
        blocker: "Payment is not available right now. Try again later.",
      },
      { status: 503 },
    );
  }

  try {
    const session = await resumeBookingCheckout(user, body.requestId);
    return NextResponse.json({
      ok: true,
      url: session.url,
      id: session.id,
      configured: true,
      reused: session.reused,
      totalCents: session.totalCents,
      amountTotal: session.totalCents,
      mode: env.value.mode,
      lineItems: "lineItems" in session ? session.lineItems : undefined,
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not start checkout.", 400);
  }
}
