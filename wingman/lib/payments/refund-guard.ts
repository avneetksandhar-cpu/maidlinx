import { livePaymentsFlagEnabled, readStripeEnv } from "@/lib/payments/env";
import { getStripeClient } from "@/services/stripe";

/**
 * Staff refunds stay in Stripe test mode.
 * A live-mode PaymentIntent is refused before any refund is created.
 */
export async function assertRefundableTestPayment(
  paymentIntentId: string,
): Promise<{ ok: true } | { ok: false; error: string; status: 403 | 502 }> {
  if (livePaymentsFlagEnabled()) {
    return { ok: false, status: 403, error: "Live payments are not switched on. This refund was not sent." };
  }
  const env = readStripeEnv();
  if (!env.ok || env.value.mode !== "test") {
    return { ok: false, status: 403, error: "Live-mode Stripe refunds are blocked. Nothing was refunded." };
  }
  try {
    const intent = await getStripeClient().paymentIntents.retrieve(paymentIntentId);
    if (intent.livemode) {
      return { ok: false, status: 403, error: "This payment is in Stripe live mode. It was not refunded." };
    }
  } catch {
    return { ok: false, status: 502, error: "Stripe could not be checked. Nothing was refunded." };
  }
  return { ok: true };
}
