import { discoveryImportIsPaidOffer } from "@/lib/catalog/availability";
import { bookingCutoffPassed } from "@/lib/events/phase2";
import type { BookingStatus } from "@/lib/events/types";

export function computeBookingStatus(args: {
  cancelled?: boolean;
  hasVerifiedAvailableOffer: boolean;
}): BookingStatus {
  if (args.cancelled) return "CANCELLED";
  if (args.hasVerifiedAvailableOffer) return "VERIFIED_AVAILABLE";
  return "DISCOVERY_ONLY";
}

export function isVerifiedAvailable(status: string | null | undefined): boolean {
  return status === "VERIFIED_AVAILABLE";
}

/**
 * Cart/Stripe gate for Wingman experiences.
 * Admin RESERVABLE / VERIFIED offer inventory, or a priced published discovery import.
 * Does not invent venue partnerships — payment is for a Wingman experience pending fulfillment.
 */
export function eventAllowsConfirmedCheckout(args: {
  bookingStatus?: string | null;
  discoveryStatus?: string | null;
  bookable?: boolean;
  reservationStatus?: string | null;
  importStatus?: string | null;
  startsAt?: Date | string | null;
  /** events.booking_cutoff_at — new bookings close at this time (startsAt when null). */
  bookingCutoffAt?: Date | string | null;
  experiencePriceCents?: number | null;
  venue?: string | null;
  title?: string | null;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
  spotsRemaining?: number | null;
  capacity?: number | null;
  now?: Date;
}): boolean {
  if (args.discoveryStatus === "cancelled" || args.discoveryStatus === "expired") return false;
  if (args.bookingStatus === "CANCELLED") return false;
  if (bookingCutoffPassed(args.bookingCutoffAt, null, args.now ?? new Date())) return false;
  if (args.reservationStatus === "RESERVABLE") return true;
  if (args.bookingStatus === "VERIFIED_AVAILABLE" && args.bookable === true) return true;
  return discoveryImportIsPaidOffer({
    discoveryStatus: args.discoveryStatus,
    importStatus: args.importStatus ?? "approved",
    bookingStatus: args.bookingStatus,
    reservationStatus: args.reservationStatus,
    startsAt: args.startsAt,
    bookingCutoffAt: args.bookingCutoffAt,
    now: args.now,
    experiencePriceCents: args.experiencePriceCents,
    venue: args.venue,
    title: args.title,
    category: args.category,
    eventType: args.eventType,
    placeCategory: args.placeCategory,
    spotsRemaining: args.spotsRemaining,
    capacity: args.capacity,
  });
}

/** Customer CTA: Book Now when checkout is allowed; otherwise View Experience. */
export function listingPrimaryAction(args: {
  bookingStatus?: string | null;
  discoveryStatus?: string | null;
  bookable?: boolean;
  reservationStatus?: string | null;
  importStatus?: string | null;
  startsAt?: Date | string | null;
  bookingCutoffAt?: Date | string | null;
  experiencePriceCents?: number | null;
  venue?: string | null;
  title?: string | null;
  category?: string | null;
  eventType?: string | null;
  placeCategory?: string | null;
}): "book_now" | "view_experience" {
  return eventAllowsConfirmedCheckout(args) ? "book_now" : "view_experience";
}
