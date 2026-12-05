import { ownerOperatedBookable } from "@/lib/bookings/owner-exemption";

export const ACTIVE_SLOT_STATUSES = ["held", "payment_pending", "confirmed", "paid"] as const;

export type SlotStatus =
  | "draft"
  | "held"
  | "payment_pending"
  | "confirmed"
  | "completed"
  | "cancelled_customer"
  | "cancelled_wingman"
  | "cancelled_admin"
  | "refunded"
  | "partially_refunded"
  | "failed"
  | "expired"
  | "paid";

export function wingmanCanBeBooked(row: {
  verificationStatus: string;
  bookable: boolean;
  active: boolean;
  ownerOperated?: boolean;
  wingmanId?: string;
}): boolean {
  if (row.bookable !== true || row.active !== true) return false;
  if (row.verificationStatus === "verified") return true;
  return ownerOperatedBookable({
    bookable: row.bookable,
    ownerOperated: row.ownerOperated,
    wingmanId: row.wingmanId,
  });
}

export function wingmanIsPubliclyListed(row: {
  verificationStatus: string;
  bookable: boolean;
  active: boolean;
  suspended: boolean;
  hidden: boolean;
}): boolean {
  return wingmanCanBeBooked(row) && row.suspended === false && row.hidden === false;
}

export const NO_ELIGIBLE_WINGMAN =
  "No Wingman is available for this time, so payment was not started.";

export const PAST_START_BLOCKED = "That time has already passed, so payment was not started.";

export const TEST_BOOKING_LIVE_BLOCKED = "Test bookings cannot be paid in live mode.";

export function livePaymentsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ENABLE_LIVE_PAYMENTS === "true";
}

/**
 * Local or preview only. Production and live payments never let a fixture host
 * open checkout. The flag is ignored when VERCEL_ENV is production.
 */
export function stagingTestHostCheckoutEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL_ENV === "production") return false;
  if (livePaymentsEnabled(env)) return false;
  return env.ALLOW_STAGING_TEST_HOST === "true";
}

/** The labeled isolated host. Never Anderson, and never a real public host. */
export const STAGING_TEST_HOST_ID = "5ed67f18-55e1-42da-8c36-d294c7566252";

export function startIsInFuture(startsAt: Date, now = new Date()): boolean {
  return !Number.isNaN(startsAt.getTime()) && startsAt.getTime() > now.getTime();
}

/** A Wingman night occupies the host's published window, not only the start minute. */
export function occupiesSameWindow(
  startMinute: number,
  otherMinute: number,
  window: { start: number; end: number },
): boolean {
  const inside = (minute: number) => minute >= window.start && minute < window.end;
  return inside(startMinute) && inside(otherMinute);
}

export function testCheckoutBlocked(args: {
  live: boolean;
  testFixture: boolean;
  hostFixture?: boolean;
  hostEmail?: string | null;
}): boolean {
  if (!args.live) return false;
  const email = (args.hostEmail ?? "").trim().toLowerCase();
  return args.testFixture || args.hostFixture === true || email.endsWith("@wingman.test");
}

/** Real customer discovery and assignment. Fixtures and *.wingman.test hosts stay out. */
export function realHostEligible(row: {
  verificationStatus: string;
  bookable: boolean;
  suspended: boolean;
  hidden: boolean;
  testFixture: boolean;
  email?: string | null;
  ownerOperated?: boolean;
  wingmanId?: string;
}): boolean {
  const email = (row.email ?? "").trim().toLowerCase();
  const allowed = wingmanCanBeBooked({
    verificationStatus: row.verificationStatus,
    bookable: row.bookable,
    active: true,
    ownerOperated: row.ownerOperated,
    wingmanId: row.wingmanId,
  });
  return allowed && row.suspended === false && row.hidden === false && row.testFixture === false && !email.endsWith("@wingman.test");
}

/** A booking holds public availability only when its host can take a real customer. */
export function holdsRealPublicAvailability(host: { testFixture: boolean; email?: string | null }): boolean {
  return realHostEligible({
    verificationStatus: "verified",
    bookable: true,
    suspended: false,
    hidden: false,
    testFixture: host.testFixture,
    email: host.email,
  });
}

export function serverFare(catalogCents: number, clientCents?: number) {
  if (!Number.isInteger(catalogCents) || catalogCents < 1) {
    throw new Error("The fare is not set on the server.");
  }
  return {
    fareCents: catalogCents,
    platformFeeCents: 0,
    taxCents: 0,
    totalCents: catalogCents,
    ignoredClientCents: clientCents ?? null,
  };
}

export function slotConflicts(
  existing: Array<{ start: string; status: string }>,
  start: string,
): boolean {
  return existing.some((row) => row.start === start && (ACTIVE_SLOT_STATUSES as readonly string[]).includes(row.status));
}

export function withinAvailability(args: {
  weekday: number;
  minute: number;
  date: string;
  windows: Array<{ weekday: number; start: number; end: number }>;
  blackouts: string[];
}): boolean {
  if (args.blackouts.includes(args.date)) return false;
  if (args.windows.length === 0) return false;
  return args.windows.some(
    (window) => window.weekday === args.weekday && args.minute >= window.start && args.minute < window.end,
  );
}

/** Reason marker for the PDF's undefined 24–48h window. Never auto-refund; an admin decides. */
export const ADMIN_REVIEW_REQUIRED = "ADMIN_REVIEW_REQUIRED";

export function refundNeedsAdminReview(reason: string): boolean {
  return reason.startsWith(ADMIN_REVIEW_REQUIRED);
}

/**
 * PDF cancellation windows (hours before start):
 * - 48h or more: 100% refund
 * - under 24h: 50% refund
 * - 24h to under 48h: NOT DEFINED. No automatic amount; flagged for admin review.
 */
export function refundForCancellation(args: {
  totalCents: number;
  startsAt: Date;
  now: Date;
  paid: boolean;
}): { refundCents: number; keptCents: number; reason: string } {
  if (!args.paid) {
    return { refundCents: 0, keptCents: 0, reason: "This hold is not paid. Cancelling releases it. No refund is due." };
  }
  const hours = (args.startsAt.getTime() - args.now.getTime()) / 3_600_000;
  if (hours >= 48) {
    return {
      refundCents: args.totalCents,
      keptCents: 0,
      reason: "Full refund of the Wingman fare. This is at least 48 hours before the night.",
    };
  }
  if (hours < 24) {
    const refundCents = Math.floor(args.totalCents / 2);
    return {
      refundCents,
      keptCents: args.totalCents - refundCents,
      reason: "50% refund of the Wingman fare. This is less than 24 hours before the night.",
    };
  }
  return {
    refundCents: 0,
    keptCents: args.totalCents,
    reason: `${ADMIN_REVIEW_REQUIRED}: Cancelling 24 to 48 hours before the night has no automatic refund. Admin will review. Do not auto-refund.`,
  };
}

/** Age policy: an underage guest denied entry gets 50% back (admin action). */
export function ageDeniedRefundCents(totalCents: number): number {
  return Math.floor(totalCents / 2);
}

/** Confirm needs an assigned Wingman AND a Stripe-paid payment row. Never infer paid. */
export function confirmBookingGate(args: {
  bookingStatus: string;
  paymentStatus: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (args.bookingStatus !== "wingman_assigned") {
    return { ok: false, error: "Confirm only after a Wingman is assigned. Assignment and confirmation stay separate." };
  }
  if (args.paymentStatus !== "paid") {
    return { ok: false, error: "This booking has no paid payment on record, so it cannot be confirmed. Confirming never marks a booking paid." };
  }
  return { ok: true };
}

/** Statuses from which a Wingman may be assigned. payment_pending is NOT paid. */
export const ASSIGNABLE_STATUSES = ["paid", "awaiting_wingman_assignment", "confirmed", "wingman_assigned"] as const;

export function canAssignWingman(status: string): boolean {
  return (ASSIGNABLE_STATUSES as readonly string[]).includes(status);
}

/**
 * Once money has moved the booking is no longer the customer's to cancel: an operator reviews it
 * and runs the refund workflow (see /legal/cancellation). Covers every post-payment status, not just
 * `paid`, because the webhook moves a paid booking straight to awaiting_wingman_assignment.
 */
export const OPERATOR_ONLY_CANCEL_STATUSES = [
  "paid",
  "awaiting_wingman_assignment",
  "wingman_assigned",
  "confirmed",
  "in_progress",
] as const;

export function customerMayCancel(args: { status: string; paymentStatus?: string | null }): boolean {
  if ((OPERATOR_ONLY_CANCEL_STATUSES as readonly string[]).includes(args.status)) return false;
  return !["paid", "partially_refunded"].includes(String(args.paymentStatus ?? ""));
}

export function canReadBooking(actor: { id: string; role: string }, ownerId: string): boolean {
  if (actor.role === "admin" || actor.role === "owner") return true;
  return actor.id === ownerId;
}

export function paymentConfirmsBooking(webhookStatus: string): boolean {
  return webhookStatus === "paid";
}

export const VENUE_DEACTIVATED_MESSAGE = "This venue is not taking new bookings right now.";

/** Deactivated or archived venues are hidden AND closed to new bookings. */
export function venueAcceptsBookings(directoryActive: unknown, notArchived: unknown = true): boolean {
  if (directoryActive === false) return false;
  if (notArchived === false) return false;
  return true;
}
