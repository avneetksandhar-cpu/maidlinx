export const PRODUCT_EVENTS = [
  "app_opened",
  "signup_started",
  "signup_completed",
  "discover_viewed",
  "experience_viewed",
  "wingman_viewed",
  "booking_started",
  "availability_selected",
  "checkout_started",
  "payment_succeeded",
  "payment_failed",
  "booking_confirmed",
  "booking_completed",
  "booking_cancelled",
  "refund_issued",
] as const;

export type ProductEventName = (typeof PRODUCT_EVENTS)[number];

const EVENT_SET = new Set<string>(PRODUCT_EVENTS);

export const CLIENT_EVENTS = new Set<ProductEventName>([
  "app_opened",
  "signup_started",
  "discover_viewed",
  "experience_viewed",
  "wingman_viewed",
  "booking_started",
  "availability_selected",
]);

export function isProductEvent(value: string): value is ProductEventName {
  return EVENT_SET.has(value);
}

export function isClientEvent(value: string): value is ProductEventName {
  return isProductEvent(value) && CLIENT_EVENTS.has(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function publicId(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return UUID.test(text) ? text : null;
}

export function signupCompletionRate(started: number, completed: number): number | null {
  if (!Number.isFinite(started) || started <= 0) return null;
  if (!Number.isFinite(completed) || completed < 0) return null;
  const ratio = Math.min(completed, started) / started;
  return Math.round(ratio * 1000) / 10;
}

export function purchaseDedupeKey(bookingId: string): string {
  return `payment_succeeded:${bookingId}`;
}

export function confirmationDedupeKey(bookingId: string): string {
  return `booking_confirmed:${bookingId}`;
}
