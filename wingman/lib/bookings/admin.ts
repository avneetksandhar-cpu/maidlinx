/**
 * Phase 3 admin bookings (Andy PDF §4). Pure helpers only (no I/O) so they are unit-testable and
 * safe to import from client components.
 *
 * Hard rules encoded here:
 *  - Booking status labels are Pending / Confirmed / Completed / Canceled / Refunded.
 *    Payment status is a separate pill and is never inferred from booking status.
 *  - A manual booking NEVER writes payments.status = 'paid'. "received_outside" is an admin
 *    attestation stored in booking_admin_actions, not a Stripe payment.
 *  - Confirm still requires a real paid payment (see confirmBookingGate in guard.ts).
 */
import { isAgreedSlug } from "@/lib/catalog/pricing";

/** Mirrors USER_PARTY_MAX in lib/catalog/guest-list (kept local so client bundles stay free of DB code). */
export const ADMIN_PARTY_MAX = 2;

export type BookingStatusLabel = "Pending" | "Confirmed" | "Completed" | "Canceled" | "Refunded";

/** PDF status labels. Assignment is NOT confirmation, so wingman_assigned stays Pending. */
export function bookingStatusLabel(status: string | null | undefined): BookingStatusLabel {
  switch (String(status ?? "")) {
    case "confirmed":
    case "in_progress":
      return "Confirmed";
    case "completed":
      return "Completed";
    case "cancelled":
    case "canceled":
      return "Canceled";
    case "refunded":
      return "Refunded";
    default:
      return "Pending";
  }
}

export type BookingStatusTone = "good" | "bad" | "warn" | "muted";

export function bookingStatusTone(status: string | null | undefined): BookingStatusTone {
  const label = bookingStatusLabel(status);
  if (label === "Confirmed" || label === "Completed") return "good";
  if (label === "Canceled") return "bad";
  if (label === "Refunded") return "muted";
  return "warn";
}

/** Operational hint shown next to the PDF label (e.g. "Awaiting payment"). Never a payment status. */
export function bookingStageHint(status: string | null | undefined): string | null {
  switch (String(status ?? "")) {
    case "draft":
    case "payment_pending":
      return "Awaiting payment";
    case "paid":
    case "awaiting_wingman_assignment":
      return "Needs Wingman";
    case "wingman_assigned":
      return "Wingman assigned · not confirmed";
    case "in_progress":
      return "In progress";
    default:
      return null;
  }
}

/** booking_admin_actions.action written when an admin attests money was received outside Stripe. */
export const OUTSIDE_PAYMENT_ACTION = "payment_received_outside";

export const ADMIN_PAYMENT_STATES = ["pending", "received_outside", "stripe_pending"] as const;
export type AdminPaymentState = (typeof ADMIN_PAYMENT_STATES)[number];

export function isAdminPaymentState(value: unknown): value is AdminPaymentState {
  return typeof value === "string" && (ADMIN_PAYMENT_STATES as readonly string[]).includes(value);
}

/**
 * Starting booking status for a manual booking.
 *  - pending / stripe_pending: customer still owes money -> payment_pending (Pay Now stays visible).
 *  - received_outside: money collected off-platform -> awaiting_wingman_assignment. NEVER 'paid'.
 */
export function initialStatusForPaymentState(state: AdminPaymentState): "payment_pending" | "awaiting_wingman_assignment" {
  return state === "received_outside" ? "awaiting_wingman_assignment" : "payment_pending";
}

/** A Wingman may be assigned at create time only after outside payment or a real paid payment. */
export function canAssignWingmanOnCreate(state: AdminPaymentState, hasRealPaidPayment = false): boolean {
  return state === "received_outside" || hasRealPaidPayment;
}

/** A confirmed-looking status is never set by manual create. */
export const CREATE_FORBIDDEN_STATUSES = ["paid", "confirmed", "completed", "refunded"] as const;

export const ADMIN_AMOUNT_MAX_CENTS = 10_000_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export type CreateBookingInput = {
  customerEmail: string | null;
  customerId: string | null;
  eventId: string | null;
  venueId: string | null;
  catalogSlug: string | null;
  startsAt: string | null;
  groupSize: number;
  paymentState: AdminPaymentState;
  /** Admin override of the quoted amount, in cents. Needs amountReason. */
  amountCents: number | null;
  amountReason: string | null;
  notes: string | null;
  wingmanId: string | null;
  reason: string;
};

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

function text(value: unknown, max: number): string | null {
  if (value == null) return null;
  const clean = String(value).trim().slice(0, max);
  return clean.length > 0 ? clean : null;
}

/** Validates the admin "create booking" payload. Pure: no DB access. */
export function validateCreateBooking(raw: unknown): Validated<CreateBookingInput> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

  const customerEmail = text(body.customerEmail, 200)?.toLowerCase() ?? null;
  const customerId = text(body.customerId ?? body.userId, 64);
  if (!customerEmail && !customerId) return { ok: false, error: "Choose a customer by email or user id." };
  if (customerEmail && !EMAIL_RE.test(customerEmail)) return { ok: false, error: "Enter a valid customer email." };
  if (customerId && !isUuid(customerId)) return { ok: false, error: "Customer id is not valid." };

  const eventId = text(body.eventId, 64);
  const venueId = text(body.venueId, 64);
  const catalogSlug = text(body.catalogSlug, 40);
  if (eventId && !isUuid(eventId)) return { ok: false, error: "Event id is not valid." };
  if (venueId && !isUuid(venueId)) return { ok: false, error: "Venue id is not valid." };
  if (!eventId) {
    if (!venueId || !catalogSlug) {
      return { ok: false, error: "Choose an event, or a venue and an experience." };
    }
    if (!isAgreedSlug(catalogSlug)) {
      return { ok: false, error: "Experience must be nightclub, dinner, or yacht." };
    }
  }

  const startsAtRaw = text(body.startsAt, 40);
  let startsAt: string | null = null;
  if (startsAtRaw) {
    const date = new Date(startsAtRaw);
    if (Number.isNaN(date.getTime())) return { ok: false, error: "Start time is not valid." };
    startsAt = date.toISOString();
  } else if (!eventId) {
    return { ok: false, error: "Add a start time." };
  }

  const groupSize = Number(body.groupSize ?? 1);
  if (!Number.isInteger(groupSize) || groupSize < 1 || groupSize > ADMIN_PARTY_MAX) {
    return { ok: false, error: "Group size must be 1 or 2." };
  }

  const paymentState = body.paymentState ?? "pending";
  if (!isAdminPaymentState(paymentState)) {
    return { ok: false, error: "Payment state must be pending, received_outside, or stripe_pending." };
  }

  let amountCents: number | null = null;
  if (body.amountCents != null && body.amountCents !== "") {
    amountCents = Number(body.amountCents);
    if (!Number.isInteger(amountCents) || amountCents < 1 || amountCents > ADMIN_AMOUNT_MAX_CENTS) {
      return { ok: false, error: "Amount must be a positive whole number of cents." };
    }
  }
  const amountReason = text(body.amountReason, 400);
  if (amountCents != null && (amountReason?.length ?? 0) < 3) {
    return { ok: false, error: "Add a reason for the amount override." };
  }
  if (amountCents != null && paymentState === "stripe_pending") {
    return {
      ok: false,
      error: "Stripe Pay Now always charges server pricing. Use pending or received_outside to set a custom amount.",
    };
  }

  const wingmanId = text(body.wingmanId, 64);
  if (wingmanId && !isUuid(wingmanId)) return { ok: false, error: "Wingman id is not valid." };

  const reason = text(body.reason, 400) ?? "Manual booking added by admin";
  if (reason.length < 3) return { ok: false, error: "Add a reason." };

  return {
    ok: true,
    value: {
      customerEmail,
      customerId,
      eventId,
      venueId,
      catalogSlug,
      startsAt,
      groupSize,
      paymentState,
      amountCents,
      amountReason,
      notes: text(body.notes, 1000),
      wingmanId,
      reason,
    },
  };
}

/**
 * Final quoted amount. Server pricing wins; an override needs a reason and is recorded.
 * When no server price exists (unknown category) the admin must supply one.
 */
export function resolveCreateAmount(args: {
  serverCents: number | null;
  overrideCents: number | null;
  overrideReason: string | null;
}): { ok: true; totalCents: number; overridden: boolean } | { ok: false; error: string } {
  const { serverCents, overrideCents, overrideReason } = args;
  if (overrideCents != null) {
    if (!Number.isInteger(overrideCents) || overrideCents < 1) return { ok: false, error: "Amount must be at least $0.01." };
    if ((overrideReason ?? "").trim().length < 3) return { ok: false, error: "Add a reason for the amount override." };
    return { ok: true, totalCents: overrideCents, overridden: overrideCents !== serverCents };
  }
  if (serverCents == null || !Number.isInteger(serverCents) || serverCents < 1) {
    return { ok: false, error: "No server price is set for this experience. Enter an amount and a reason." };
  }
  return { ok: true, totalCents: serverCents, overridden: false };
}

/** Statuses where schedule / party / assignment edits are blocked. Notes and contact still allowed. */
export const LOCKED_EDIT_STATUSES = ["cancelled", "refunded", "completed"] as const;

export function bookingIsLocked(status: string): boolean {
  return (LOCKED_EDIT_STATUSES as readonly string[]).includes(status);
}

/**
 * Limited manual status machine for PATCH. Everything else goes through POST actions
 * (confirm / complete / cancel / refund) so gates and side effects still run.
 *  - payment_pending|draft -> cancelled
 *  - payment_pending|draft -> awaiting_wingman_assignment ONLY when payment was recorded outside Stripe
 *  - awaiting_wingman_assignment -> cancelled
 *  - wingman_assigned -> awaiting_wingman_assignment (unassign) | cancelled
 * Paid bookings cannot be cancelled here: the refund workflow must run.
 */
export function manualStatusAllowed(args: {
  from: string;
  to: string;
  outsidePaymentRecorded: boolean;
  stripePaid: boolean;
}): { ok: true } | { ok: false; error: string } {
  const { from, to } = args;
  if (from === to) return { ok: true };
  if (to === "paid" || to === "confirmed" || to === "completed" || to === "refunded") {
    return { ok: false, error: `Use the ${to === "paid" ? "Stripe webhook" : to === "refunded" ? "refund" : to} action. Status cannot be set to ${to} by edit.` };
  }
  if (to === "cancelled") {
    if (args.stripePaid) {
      return { ok: false, error: "This booking is paid. Cancel it from the action panel and run the refund workflow." };
    }
    if (["draft", "payment_pending", "awaiting_wingman_assignment", "wingman_assigned"].includes(from)) return { ok: true };
    return { ok: false, error: `A ${from} booking cannot be canceled by edit.` };
  }
  if (to === "awaiting_wingman_assignment") {
    if (from === "wingman_assigned") return { ok: true };
    if ((from === "payment_pending" || from === "draft") && args.outsidePaymentRecorded) return { ok: true };
    return {
      ok: false,
      error: "A booking only moves to awaiting assignment after payment was recorded as received outside Stripe, or is unassigned.",
    };
  }
  return { ok: false, error: `Status ${to} cannot be set by edit.` };
}

/** Cancel is allowed from these statuses (expanded for Phase 3). */
export const CANCELABLE_STATUSES = [
  "draft",
  "payment_pending",
  "paid",
  "awaiting_wingman_assignment",
  "wingman_assigned",
  "confirmed",
] as const;

export function canCancelStatus(status: string): boolean {
  return (CANCELABLE_STATUSES as readonly string[]).includes(status);
}

/** Reminder returned (and shown) when a Stripe-paid booking is canceled. Cancel never refunds. */
export const PAID_CANCEL_REMINDER =
  "This booking was paid through Stripe. Canceling does not refund the customer. Use the refund workflow (full, partial, or age policy) now.";

export function cancelRefundReminder(args: { stripePaid: boolean; refundedCents?: number | null }): string | null {
  if (!args.stripePaid) return null;
  if (Number(args.refundedCents ?? 0) > 0) return null;
  return PAID_CANCEL_REMINDER;
}

export type EditPatchInput = {
  reason: string;
  startsAt?: string;
  groupSize?: number;
  /** string = assign, null = unassign, undefined = unchanged */
  assignedWingmanId?: string | null;
  internalNote?: string | null;
  /** Customer-visible meeting instructions. Null clears an admin override. */
  meetingInstructions?: string | null;
  specialRequests?: string | null;
  status?: string;
  customerName?: string;
  customerPhone?: string;
  /** Required when a paid booking's guests / time / wingman change. Never alters payments.amount_cents. */
  paidChangeReason?: string;
};

/** Validates PATCH payload shape. `paid` = a real Stripe paid payment exists. */
export function validateEditPatch(raw: unknown, ctx: { paid: boolean; currentGroupSize?: number }): Validated<EditPatchInput> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const reason = text(body.reason, 400);
  if (!reason || reason.length < 3) return { ok: false, error: "Add a reason for this edit." };
  const out: EditPatchInput = { reason };

  if (body.startsAt !== undefined) {
    const date = new Date(String(body.startsAt));
    if (Number.isNaN(date.getTime())) return { ok: false, error: "Start time is not valid." };
    out.startsAt = date.toISOString();
  }
  if (body.groupSize !== undefined) {
    const n = Number(body.groupSize);
    if (!Number.isInteger(n) || n < 1 || n > ADMIN_PARTY_MAX) return { ok: false, error: "Group size must be 1 or 2." };
    out.groupSize = n;
  }
  if (body.assignedWingmanId !== undefined) {
    if (body.assignedWingmanId === null || body.assignedWingmanId === "") out.assignedWingmanId = null;
    else if (isUuid(body.assignedWingmanId)) out.assignedWingmanId = String(body.assignedWingmanId);
    else return { ok: false, error: "Wingman id is not valid." };
  }
  if (body.internalNote !== undefined) out.internalNote = text(body.internalNote, 1000);
  if (body.meetingInstructions !== undefined) out.meetingInstructions = text(body.meetingInstructions, 800);
  if (body.specialRequests !== undefined) out.specialRequests = text(body.specialRequests, 1000);
  if (body.status !== undefined) {
    const status = String(body.status).trim();
    if (!status) return { ok: false, error: "Status is not valid." };
    out.status = status;
  }
  if (body.customerName !== undefined) {
    const name = String(body.customerName).trim().slice(0, 80);
    if (name.length < 2) return { ok: false, error: "Customer name needs at least 2 characters." };
    out.customerName = name;
  }
  if (body.customerPhone !== undefined) {
    const phone = String(body.customerPhone).trim().slice(0, 40);
    if (phone.replace(/\D/g, "").length < 10) return { ok: false, error: "Phone needs at least 10 digits." };
    out.customerPhone = phone;
  }
  const paidReason = text(body.paidChangeReason, 400);
  if (paidReason) out.paidChangeReason = paidReason;

  const changesPaidTerms =
    (out.groupSize !== undefined && out.groupSize !== ctx.currentGroupSize) || out.startsAt !== undefined;
  if (ctx.paid && changesPaidTerms && (out.paidChangeReason?.length ?? 0) < 5) {
    return {
      ok: false,
      error:
        "This booking is paid. Changing guests or time needs a paid-change reason. The Stripe payment amount is never altered by an edit.",
    };
  }

  const keys = Object.keys(out).filter((key) => key !== "reason" && key !== "paidChangeReason");
  if (keys.length === 0) return { ok: false, error: "Nothing to change." };
  return { ok: true, value: out };
}

/** True when the edit touches schedule / party / assignment / status (blocked on locked bookings). */
export function editTouchesLockedFields(patch: EditPatchInput): boolean {
  return (
    patch.startsAt !== undefined ||
    patch.groupSize !== undefined ||
    patch.assignedWingmanId !== undefined ||
    patch.status !== undefined
  );
}

/** ILIKE pattern for the server `q` search. Escapes %, _ and \. Empty = no filter. */
export function bookingSearchPattern(q: string | null | undefined): string {
  const clean = String(q ?? "").trim().slice(0, 80);
  if (!clean) return "";
  return `%${clean.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

export const BOOKINGS_PAGE_SIZE = 40;

export function clampPage(limit: unknown, offset: unknown): { limit: number; offset: number } {
  const l = Number(limit);
  const o = Number(offset);
  return {
    limit: Number.isInteger(l) && l >= 1 ? Math.min(l, 100) : BOOKINGS_PAGE_SIZE,
    offset: Number.isInteger(o) && o >= 0 ? Math.min(o, 100_000) : 0,
  };
}

/** Compact audit text for a PATCH. Keeps values short; never includes payment amounts as changed. */
export function describeEdit(patch: EditPatchInput): string {
  const parts: string[] = [];
  if (patch.startsAt !== undefined) parts.push(`starts_at=${patch.startsAt}`);
  if (patch.groupSize !== undefined) parts.push(`group_size=${patch.groupSize}`);
  if (patch.assignedWingmanId !== undefined) parts.push(`wingman=${patch.assignedWingmanId ?? "none"}`);
  if (patch.status !== undefined) parts.push(`status=${patch.status}`);
  if (patch.internalNote !== undefined) parts.push("internal_note");
  if (patch.meetingInstructions !== undefined) parts.push("meeting_instructions");
  if (patch.specialRequests !== undefined) parts.push("special_requests");
  if (patch.customerName !== undefined) parts.push("customer_name");
  if (patch.customerPhone !== undefined) parts.push("customer_phone");
  return parts.join(", ");
}
