import { OWNER_OPERATED_WINGMAN_ID } from "@/lib/bookings/owner-exemption";

/** Sandbox Connect only. Production stays on its existing test keys until a live platform exists. */
export function connectPayoutEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.STRIPE_CONNECT_SANDBOX !== "true") return false;
  if (env.ENABLE_LIVE_PAYMENTS === "true") return false;
  const secret = env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (secret.startsWith("sk_live_") || secret.startsWith("rk_live_")) return false;
  return (env.WINGMAN_CONNECT_ACCOUNT_ID?.trim() ?? "").startsWith("acct_");
}

export function wingmanTransferCents(chargeCents: number, platformTakeCents: number): number {
  if (!Number.isInteger(chargeCents) || chargeCents < 1) return 0;
  const take = Number.isInteger(platformTakeCents) && platformTakeCents > 0 ? platformTakeCents : 0;
  return Math.max(0, chargeCents - take);
}

export type CompletionPayoutPlan = {
  amountCents: number;
  currency: "usd";
  destinationAccountId: string;
  idempotencyKey: string;
  sourceTransaction: string | null;
};

export function planCompletionPayout(args: {
  enabled: boolean;
  requestId: string;
  chargeCents: number;
  platformTakeCents: number;
  destinationAccountId: string | null;
  sourceChargeId: string | null;
  assignedWingmanId: string | null;
}): { ok: true; plan: CompletionPayoutPlan } | { ok: false; reason: "not_configured" | "nothing_to_transfer" | "wrong_wingman" | "no_charge" } {
  if (!args.enabled || !args.destinationAccountId?.startsWith("acct_")) {
    return { ok: false, reason: "not_configured" };
  }
  if (args.assignedWingmanId !== OWNER_OPERATED_WINGMAN_ID) {
    return { ok: false, reason: "wrong_wingman" };
  }
  if (!args.sourceChargeId?.startsWith("ch_")) return { ok: false, reason: "no_charge" };
  const amountCents = wingmanTransferCents(args.chargeCents, args.platformTakeCents);
  if (amountCents < 1) return { ok: false, reason: "nothing_to_transfer" };
  const source = args.sourceChargeId?.startsWith("ch_") ? args.sourceChargeId : null;
  return {
    ok: true,
    plan: {
      amountCents,
      currency: "usd",
      destinationAccountId: args.destinationAccountId,
      idempotencyKey: `wingman-payout:${args.requestId}`,
      sourceTransaction: source,
    },
  };
}

type TransferClient = {
  transfers: {
    create: (
      params: {
        amount: number;
        currency: "usd";
        destination: string;
        source_transaction?: string;
      },
      options: { idempotencyKey: string },
    ) => Promise<{ id: string }>;
  };
};

/** Moves the Wingman's share after the night is completed. Does not charge the customer. */
export async function createCompletionTransfer(
  stripe: TransferClient,
  plan: CompletionPayoutPlan,
): Promise<{ id: string; amountCents: number }> {
  const transfer = await stripe.transfers.create(
    {
      amount: plan.amountCents,
      currency: plan.currency,
      destination: plan.destinationAccountId,
      ...(plan.sourceTransaction ? { source_transaction: plan.sourceTransaction } : {}),
    },
    { idempotencyKey: plan.idempotencyKey },
  );
  return { id: transfer.id, amountCents: plan.amountCents };
}
