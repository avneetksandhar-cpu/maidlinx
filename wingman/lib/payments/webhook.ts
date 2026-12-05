export type PaymentRecord = {
  id: string;
  stripeEventId: string | null;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
  status: string;
  refundedCents: number;
  disputeStatus: string | null;
};

export type WebhookApplyResult = {
  applied: boolean;
  duplicate: boolean;
  nextStatus: string;
  paymentIntentId?: string;
  checkoutSessionId?: string;
  refundedCents?: number;
  disputeStatus?: string | null;
};

export function applyStripeWebhookEvent(args: {
  eventId: string;
  type: string;
  alreadyProcessed: boolean;
  checkoutSessionId?: string | null;
  paymentIntentId?: string | null;
  refundedCents?: number;
  /** Required for checkout.session.completed — mark paid only when Stripe says paid. */
  paymentStatus?: string | null;
}): WebhookApplyResult {
  if (args.alreadyProcessed) {
    return { applied: false, duplicate: true, nextStatus: "unchanged" };
  }

  switch (args.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      // Delayed methods: `completed` arrives unpaid (ignored), the money lands on async_payment_succeeded.
      // Success URL must not mark paid. Webhook marks paid only when payment_status is paid.
      if (args.paymentStatus !== "paid") {
        return {
          applied: false,
          duplicate: false,
          nextStatus: "ignored",
          paymentIntentId: args.paymentIntentId ?? undefined,
          checkoutSessionId: args.checkoutSessionId ?? undefined,
        };
      }
      return {
        applied: true,
        duplicate: false,
        nextStatus: "paid",
        paymentIntentId: args.paymentIntentId ?? undefined,
        checkoutSessionId: args.checkoutSessionId ?? undefined,
      };
    case "payment_intent.succeeded":
      return {
        applied: true,
        duplicate: false,
        nextStatus: "paid",
        paymentIntentId: args.paymentIntentId ?? undefined,
        checkoutSessionId: args.checkoutSessionId ?? undefined,
      };
    case "charge.refunded":
    case "refund.created":
      return {
        applied: true,
        duplicate: false,
        nextStatus: "refunded",
        refundedCents: args.refundedCents ?? 0,
      };
    case "charge.dispute.created":
      return {
        applied: true,
        duplicate: false,
        nextStatus: "disputed",
        disputeStatus: "open",
      };
    case "charge.dispute.closed":
      return {
        applied: true,
        duplicate: false,
        nextStatus: "disputed",
        disputeStatus: "closed",
      };
    case "payment_intent.payment_failed":
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
      return {
        applied: false,
        duplicate: false,
        nextStatus: "payment_failed",
      };
    default:
      return { applied: false, duplicate: false, nextStatus: "ignored" };
  }
}
