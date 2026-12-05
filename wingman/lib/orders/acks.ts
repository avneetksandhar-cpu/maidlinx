import {
  CHECKOUT_POLICY_ITEMS,
  CHECKOUT_TERMS_VERSION,
  type CheckoutPolicyItemKey,
} from "@/lib/orders/terms";

/** Every itemized payment acknowledgement must be true before Confirm and Pay. */
export const REQUIRED_CHECKOUT_ACKS = CHECKOUT_POLICY_ITEMS.map((item) => item.key);

export type CheckoutAckKey = CheckoutPolicyItemKey;

export type CheckoutConsentInput = {
  acks?: Partial<Record<CheckoutAckKey, boolean>> | null;
  termsVersion?: string | null;
};

/** Every payment acknowledgement must be true before Confirm and Pay. */
export function checkoutAcksComplete(acks: Partial<Record<CheckoutAckKey, boolean>> | null | undefined): boolean {
  if (!acks) return false;
  return REQUIRED_CHECKOUT_ACKS.every((key) => acks[key] === true);
}

/** Client must send the current terms package version with every item checked. */
export function checkoutConsentComplete(input: CheckoutConsentInput): boolean {
  return checkoutAcksComplete(input.acks) && input.termsVersion === CHECKOUT_TERMS_VERSION;
}

/** Empty unchecked map for UI state (never pre-checked). */
export function emptyCheckoutAcks(): Record<CheckoutAckKey, boolean> {
  return Object.fromEntries(REQUIRED_CHECKOUT_ACKS.map((key) => [key, false])) as Record<
    CheckoutAckKey,
    boolean
  >;
}
