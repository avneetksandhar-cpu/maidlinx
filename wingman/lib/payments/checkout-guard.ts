import type { RequestStatus } from "@/lib/marketplace/constants";
import { paymentUnlocked } from "@/lib/marketplace/request-machine";

export const PAID_OR_LATER: RequestStatus[] = [
  "paid",
  "confirmed",
  "in_progress",
  "completed",
  "refunded",
  "disputed",
];

export type CartPriceChange = {
  id: string;
  label: string;
  fromCents: number | null;
  toCents: number;
  fromStart: string | null;
  toStart: string | null;
};

function money(cents: number): string {
  const amount = cents / 100;
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function sameInstant(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left || !right) return true;
  const a = new Date(left).getTime();
  const b = new Date(right).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return left === right;
  return a === b;
}

/** Differences between the price the customer added and the price saved now. */
export function describeCartChanges(
  sources: Array<{
    id: string;
    clientAmountCents?: number | null;
    startsAt?: string | null;
    eventTitle?: string | null;
    experienceName?: string | null;
  }>,
  priced: Array<{
    id: string;
    unitPriceCents: number;
    startsAt?: string | null;
    label?: string | null;
    eventTitle?: string | null;
  }>,
): CartPriceChange[] {
  const changes: CartPriceChange[] = [];
  for (const line of priced) {
    const source =
      sources.find((item) => item.id === line.id) ??
      sources.find((item) => line.id.startsWith(`${item.id}-`));
    if (!source) continue;
    const fromCents =
      source.clientAmountCents == null || !Number.isFinite(Number(source.clientAmountCents))
        ? null
        : Math.round(Number(source.clientAmountCents));
    const priceChanged = fromCents != null && fromCents !== line.unitPriceCents;
    const timeChanged = !sameInstant(source.startsAt, line.startsAt);
    if (!priceChanged && !timeChanged) continue;
    changes.push({
      id: line.id,
      label: line.label || source.eventTitle || source.experienceName || "This booking",
      fromCents: priceChanged ? fromCents : null,
      toCents: line.unitPriceCents,
      fromStart: timeChanged ? source.startsAt ?? null : null,
      toStart: timeChanged ? line.startsAt ?? null : null,
    });
  }
  return changes;
}

export function cartChangeMessage(change: CartPriceChange): string {
  const parts: string[] = [];
  if (change.fromCents != null && change.fromCents !== change.toCents) {
    parts.push(`the price changed from ${money(change.fromCents)} to ${money(change.toCents)}`);
  }
  if (change.fromStart && change.toStart) parts.push("the date or time changed");
  const detail = parts.join(" and ");
  return `${change.label}: ${detail}. Confirm to continue at the current saved price. Bookings already paid keep their original price.`;
}

export function assertServerPrice(args: {
  quoteTotalCents: number;
  clientAmountCents?: number | null;
}): void {
  if (args.clientAmountCents == null) return;
  if (!Number.isFinite(args.clientAmountCents)) {
    throw new Error("Client price is invalid. Server quote total is authoritative.");
  }
  if (Math.round(args.clientAmountCents) !== args.quoteTotalCents) {
    throw new Error("Client price does not match the server quote. Checkout blocked.");
  }
}

export function assertCheckoutAllowed(args: {
  status: RequestStatus;
  existingPaid: boolean;
}): void {
  if (args.existingPaid || PAID_OR_LATER.includes(args.status)) {
    throw new Error("Payment already recorded. Duplicate checkout is blocked.");
  }
  if (!paymentUnlocked(args.status)) {
    throw new Error("Payment is unavailable until the quote is ready for checkout.");
  }
}

export function isFailedPaymentEvent(type: string): boolean {
  return (
    type === "payment_intent.payment_failed" ||
    type === "checkout.session.expired" ||
    type === "checkout.session.async_payment_failed"
  );
}
