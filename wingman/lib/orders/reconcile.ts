import type { PoolClient } from "pg";
import { confirmPaidOrder } from "@/lib/orders/confirm";
import { readStripeEnv } from "@/lib/payments/env";
import { getStripeClient } from "@/services/stripe";

export function stripeCheckoutLooksPaid(session: {
  payment_status?: string | null;
  status?: string | null;
}) {
  // Mark paid only when Stripe payment_status is paid — not merely session complete.
  return session.payment_status === "paid";
}

export function paymentIntentIdFromSession(session: { payment_intent?: unknown }) {
  const intent = session.payment_intent;
  if (typeof intent === "string") return intent;
  if (intent && typeof intent === "object" && "id" in intent && typeof intent.id === "string") {
    return intent.id;
  }
  return null;
}

export async function reconcileOrderIfStripePaid(
  client: PoolClient,
  order: { id: string; status: string; stripe_checkout_session_id: string | null },
) {
  if (order.status !== "pending_payment" || !order.stripe_checkout_session_id) return false;
  const env = readStripeEnv();
  if (!env.ok) return false;
  try {
    const session = await getStripeClient().checkout.sessions.retrieve(order.stripe_checkout_session_id);
    if (!stripeCheckoutLooksPaid(session)) return false;
    const paymentIntentId = paymentIntentIdFromSession(session);
    await confirmPaidOrder(client, order.id, paymentIntentId);
    return true;
  } catch {
    return false;
  }
}
