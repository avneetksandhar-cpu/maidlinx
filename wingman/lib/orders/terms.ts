/** Guest-facing checkout terms package. Bump package + item version ids when copy/policies change. */
export const CHECKOUT_TERMS_VERSION = "2026-11-11-itemized";

export const CHECKOUT_AGE_ID_NOTICE =
  "21+ only. Valid government-issued photo ID required upon arrival";

/** Every booking shows the in-person 21+ / ID arrival notice. Admission is 21+ only. */
export function experienceRequiresArrivalId(_slug?: string | null): boolean {
  return true;
}

export const CHECKOUT_POLICY_LINKS = [
  { href: "/legal/terms", label: "Terms & Conditions" },
  { href: "/legal/cancellation", label: "Cancellation Policy" },
  { href: "/legal/refund", label: "Refund Policy" },
  { href: "/legal/privacy", label: "Privacy Policy" },
] as const;

/**
 * Itemized payment-screen checklist. Every applicable box must be checked before Pay.
 * Do not pre-check. Each item has its own policy version id for order audit.
 */
export type CheckoutPolicyItem = {
  key: "bookingTerms" | "cancellationRefund" | "age21" | "inPersonId" | "venueConfirmation";
  versionId: string;
  label: string;
  href: string | null;
  hrefLabel: string | null;
  secondaryHref?: string | null;
  secondaryHrefLabel?: string | null;
};

export const CHECKOUT_POLICY_ITEMS: readonly CheckoutPolicyItem[] = [
  {
    key: "bookingTerms",
    versionId: "booking-terms-2026-11-11",
    label:
      "I have read and agree to the booking Terms & Conditions that govern this Wingman experience.",
    href: "/legal/terms",
    hrefLabel: "Terms & Conditions",
  },
  {
    key: "cancellationRefund",
    versionId: "cancellation-refund-2026-11-11",
    label:
      "I have read and agree to the Cancellation Policy and Refund Policy for this booking.",
    href: "/legal/cancellation",
    hrefLabel: "Cancellation Policy",
    secondaryHref: "/legal/refund",
    secondaryHrefLabel: "Refund Policy",
  },
  {
    key: "age21",
    versionId: "age-21-2026-11-11",
    label: "I confirm every guest on this booking is 21 years of age or older.",
    href: null,
    hrefLabel: null,
  },
  {
    key: "inPersonId",
    versionId: "in-person-id-2026-11-11",
    label:
      "I understand a valid government-issued photo ID is required upon arrival and is checked in person — Wingman does not collect ID uploads in checkout.",
    href: null,
    hrefLabel: null,
  },
  {
    key: "venueConfirmation",
    versionId: "venue-confirmation-2026-11-11",
    label:
      "I understand payment confirms my booking request and payment only. It does not confirm a table or venue reservation until the venue separately confirms.",
    href: null,
    hrefLabel: null,
  },
];

export type CheckoutPolicyItemKey = CheckoutPolicyItem["key"];

export type CheckoutConsentRecord = {
  packageVersion: string;
  acceptedAt: string;
  items: Array<{
    key: CheckoutPolicyItemKey;
    versionId: string;
    accepted: true;
    acceptedAt: string;
  }>;
};

/** Build the JSON audit payload stored on the order at Stripe session create. */
export function buildCheckoutConsentRecord(acceptedAt: Date): CheckoutConsentRecord {
  const iso = acceptedAt.toISOString();
  return {
    packageVersion: CHECKOUT_TERMS_VERSION,
    acceptedAt: iso,
    items: CHECKOUT_POLICY_ITEMS.map((item) => ({
      key: item.key,
      versionId: item.versionId,
      accepted: true as const,
      acceptedAt: iso,
    })),
  };
}
