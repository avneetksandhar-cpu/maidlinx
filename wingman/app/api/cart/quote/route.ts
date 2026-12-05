import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/http";
import { expandCartItems } from "@/lib/cart/expand";
import type { CartItemInput } from "@/lib/catalog/types";
import { priceCartItems } from "@/lib/orders/checkout";
import { cartChangeMessage, describeCartChanges } from "@/lib/payments/checkout-guard";
import { readStripeEnv } from "@/lib/payments/env";

export const runtime = "nodejs";

/** Server price preview for cart / Confirm and Pay. Does not create a Stripe session. */
export async function POST(request: Request) {
  let body: { items?: CartItemInput[] };
  try {
    body = (await request.json()) as { items?: CartItemInput[] };
  } catch {
    return jsonError("Invalid request.", 400);
  }
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return jsonError("Add something to your cart first.", 400);
  }

  try {
    const priced = await priceCartItems(
      expandCartItems(body.items.map((item) => ({ ...item, clientAmountCents: null }))),
    );
    const currency = priced[0]?.currency ?? "usd";
    const lines = priced.map((item) => ({
      id: item.id,
      kind: item.kind,
      label: item.label,
      quantity: 1,
      currency: item.currency ?? currency,
      unitPriceCents: item.unitPriceCents,
      lineTotalCents: item.unitPriceCents,
      guestCount: item.guestCount,
      drinkOption: item.drinkOption ?? null,
      startsAt: item.startsAt ?? null,
    }));
    const changes = describeCartChanges(body.items, priced).map(cartChangeMessage);
    const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    const stripe = readStripeEnv();
    return NextResponse.json({
      currency,
      lines,
      subtotalCents,
      feeCents: 0,
      totalCents: subtotalCents,
      changes,
      // Match real Checkout Session mode — never hardcode "test" when Production is live.
      stripeMode: stripe.ok ? stripe.value.mode : null,
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not price this cart.", 400);
  }
}
