import { getSql } from "@/lib/neon";
import { connectPayoutEnabled, createCompletionTransfer, planCompletionPayout } from "@/lib/payments/connect-payout";
import { getStripeClient } from "@/services/stripe";

export type PayoutRelease =
  | { status: "not_configured" }
  | { status: "skipped"; reason: string }
  | { status: "already_transferred"; transferId: string }
  | { status: "transferred"; transferId: string; amountCents: number }
  | { status: "failed"; message: string };

type PayoutRow = {
  assigned_wingman_id: string | null;
  night_plan: { platformTakeCents?: number } | null;
  total_cents: number | null;
  payment_id: string | null;
  stripe_payment_intent_id: string | null;
  connect_transfer_id: string | null;
};

/** After a night is completed, move Anderson's share. No customer charge is created here. */
export async function releaseCompletionPayout(requestId: string): Promise<PayoutRelease> {
  if (!connectPayoutEnabled()) return { status: "not_configured" };

  const rows = (await getSql()`
    SELECT r.assigned_wingman_id, r.night_plan, q.total_cents,
           p.id AS payment_id, p.stripe_payment_intent_id, p.connect_transfer_id
    FROM booking_requests r
    LEFT JOIN quotes q ON q.request_id = r.id
    LEFT JOIN payments p ON p.request_id = r.id
    WHERE r.id = ${requestId}::uuid
    ORDER BY p.created_at DESC NULLS LAST
    LIMIT 1
  `) as PayoutRow[];
  const row = rows[0];
  if (!row) return { status: "skipped", reason: "booking_missing" };
  if (row.connect_transfer_id) return { status: "already_transferred", transferId: row.connect_transfer_id };

  let sourceChargeId: string | null = null;
  try {
    const stripe = getStripeClient();
    if (row.stripe_payment_intent_id) {
      const intent = await stripe.paymentIntents.retrieve(row.stripe_payment_intent_id);
      sourceChargeId = typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id ?? null;
    }
    const take = row.night_plan?.platformTakeCents;
    const planned = planCompletionPayout({
      enabled: true,
      requestId,
      chargeCents: Number(row.total_cents ?? 0),
      platformTakeCents: typeof take === "number" ? take : 10_000,
      destinationAccountId: process.env.WINGMAN_CONNECT_ACCOUNT_ID ?? null,
      sourceChargeId,
      assignedWingmanId: row.assigned_wingman_id,
    });
    if (!planned.ok) return { status: "skipped", reason: planned.reason };
    const transfer = await createCompletionTransfer(stripe, planned.plan);
    if (row.payment_id) {
      await getSql()`
        UPDATE payments
        SET connect_transfer_id = ${transfer.id}, connect_transfer_cents = ${transfer.amountCents}, updated_at = now()
        WHERE id = ${row.payment_id}::uuid AND connect_transfer_id IS NULL
      `;
    }
    return { status: "transferred", transferId: transfer.id, amountCents: transfer.amountCents };
  } catch (error) {
    return { status: "failed", message: error instanceof Error ? error.message : "Payout was not sent." };
  }
}
