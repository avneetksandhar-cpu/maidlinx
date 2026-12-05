/**
 * Pure refund rules shared by the operator refund route and the Stripe webhook.
 * No policy windows live here (those are a business decision, see ops/CANCELLATION_POLICY_DECISIONS.md):
 * this only guarantees money math is safe — no over-refund, no duplicate refund, and no "refunded"
 * label before the processor says the refund succeeded.
 */

export type RefundPlan =
  | { ok: true; amountCents: number; remainingAfterCents: number; full: boolean }
  | { ok: false; error: string; status: 400 | 409 };

export function planRefund(args: {
  action: "refund_full" | "refund_partial";
  /** What the customer was charged for this booking. */
  totalCents: number;
  /** Already refunded (sum of earlier refunds). */
  refundedCents: number;
  requestedCents?: number | null;
  paymentStatus: string | null;
  hasPaymentIntent: boolean;
}): RefundPlan {
  if (!args.hasPaymentIntent) return { ok: false, error: "There is no Stripe payment to refund.", status: 409 };
  if (args.paymentStatus !== "paid" && args.paymentStatus !== "partially_refunded") {
    return { ok: false, error: "Only a paid booking can be refunded.", status: 409 };
  }
  const total = Math.trunc(Number(args.totalCents));
  const refunded = Math.max(0, Math.trunc(Number(args.refundedCents) || 0));
  if (!Number.isInteger(total) || total < 1) return { ok: false, error: "Refund amount is not valid.", status: 400 };
  const remaining = total - refunded;
  if (remaining < 1) return { ok: false, error: "This booking has already been fully refunded.", status: 409 };
  const amount = args.action === "refund_full" ? remaining : Number(args.requestedCents);
  if (!Number.isInteger(amount) || amount < 1) return { ok: false, error: "Refund amount is not valid.", status: 400 };
  if (amount > remaining) {
    return { ok: false, error: `Only ${remaining} cents remain refundable on this booking.`, status: 400 };
  }
  return { ok: true, amountCents: amount, remainingAfterCents: remaining - amount, full: amount === remaining };
}

/** Same booking + same refunded-so-far + same amount ⇒ same key ⇒ Stripe returns the original refund. */
export function refundIdempotencyKey(requestId: string, refundedSoFarCents: number, amountCents: number): string {
  return `refund-${requestId}-${Math.max(0, Math.trunc(refundedSoFarCents))}-${Math.trunc(amountCents)}`;
}

export type RefundOutcome = "completed" | "pending" | "failed";

/** Only Stripe's own `succeeded` counts. Anything in flight stays pending until the webhook says so. */
export function refundOutcome(stripeRefundStatus: string | null | undefined): RefundOutcome {
  if (stripeRefundStatus === "succeeded") return "completed";
  if (stripeRefundStatus === "failed" || stripeRefundStatus === "canceled") return "failed";
  return "pending";
}

/** From a charge.refunded webhook: partial refunds must not flip a booking to "refunded". */
export function refundKindFromCharge(args: {
  amountRefundedCents: number;
  chargeAmountCents: number | null;
}): "none" | "partial" | "full" {
  const refunded = Math.max(0, Math.trunc(args.amountRefundedCents || 0));
  if (refunded < 1) return "none";
  const charged = args.chargeAmountCents;
  if (charged == null || !Number.isFinite(charged) || charged < 1) return "partial";
  return refunded >= charged ? "full" : "partial";
}
