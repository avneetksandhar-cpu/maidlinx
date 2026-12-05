import type { PoolClient } from "pg";
import type { AuthUser } from "@/lib/auth/types";
import { customerNightPlanAnswers, type BookingAnswer } from "@/lib/account/night-plan";
import {
  hasPaidReceipt,
  historyLabel,
  includeTestFixturesInHistory,
} from "@/lib/account/history";
import { displayedGuestCount, unpaidPartyNote } from "@/lib/catalog/party-size";
import {
  addressForCustomer,
  bookingTermsAreSettled,
  includedForCustomer,
  meetingInstructionsForCustomer,
  customerWingmanPhoto,
  publicWingmanBio,
  readPurchasedTerms,
} from "@/lib/bookings/purchased-terms";

export type AccountBookingRow = {
  id: string;
  bookingId: string | null;
  status: string;
  occasion: string;
  startsAt: string;
  createdAt: string;
  isTestFixture: boolean;
  eventId: string | null;
  eventExternalId: string | null;
  eventName: string | null;
  source: string;
  quoteCents: number | null;
  paymentId: string | null;
  amountCents: number | null;
  paymentStatus: string | null;
  stripeCheckoutSessionId: string | null;
  paidAt: string | null;
  last4: string | null;
  brand: string | null;
  receiptUrl: string | null;
  // Enrichment (all optional-safe; null when the join has nothing).
  groupSize: number | null;
  experienceCategory?: string | null;
  drinkOption: string | null;
  bookingKind: string | null;
  venueConfirmation?: string | null;
  nightPlan: unknown;
  catalogSlug: string | null;
  area: string | null;
  endsAt: string | null;
  eventImageUrl: string | null;
  eventImageVerified: boolean;
  eventImageAttribution: string | null;
  eventImageReviewRequired: boolean;
  venueName: string | null;
  venueSlug: string | null;
  venueAddress: string | null;
  venueLatitude: number | null;
  venueLongitude: number | null;
  eventLatitude?: number | null;
  eventLongitude?: number | null;
  venueHeroPhoto: string | null;
  venueImageAttribution: string | null;
  venueImageReviewRequired: boolean;
  wingmanName: string | null;
  wingmanBiography: string | null;
  wingmanPhotoUrl: string | null;
  wingmanPublic: boolean;
  nightPassCode: string | null;
  currency: string | null;
  refundedCents: number | null;
  eventIncluded: string | null;
  eventInstructions: string | null;
};

export type AccountBookingView = {
  id: string;
  bookingId: string | null;
  status: string;
  title: string;
  startsAt: string;
  createdAt: string;
  eventId: string | null;
  eventExternalId: string | null;
  source: string;
  canBookAgain: boolean;
  amountCents: number | null;
  testLabel: string | null;
  paymentStatus: string | null;
  last4: string | null;
  brand: string | null;
  receiptUrl: string | null;
  paymentId: string | null;
  paidAt: string | null;
  // Fields shared with features/bookings CustomerBooking.
  venueName: string | null;
  venueSlug: string | null;
  venueAddress: string | null;
  venueLatitude: number | null;
  venueLongitude: number | null;
  eventLatitude?: number | null;
  eventLongitude?: number | null;
  guestCount: number | null;
  partySizeNote?: string | null;
  catalogSlug: string | null;
  bookingKind: string | null;
  venueConfirmation?: string | null;
  imageUrl: string | null;
  imageAttribution: string | null;
  venuePhoto: string | null;
  wingmanName: string | null;
  wingmanPhotoUrl: string | null;
  wingmanBio: string | null;
  drinkOption: string | null;
  area: string | null;
  endsAt: string | null;
  nightPassCode: string | null;
  currency: string | null;
  refundedCents: number | null;
  included: string | null;
  meetingInstructions: string | null;
  /** Customer-safe night plan / Q&A fields. */
  answers: BookingAnswer[];
};

const BOOKING_SELECT = `
  SELECT r.id,
         b.id AS booking_id,
         r.status,
         r.occasion,
         r.source,
         r.starts_at,
         r.created_at,
         COALESCE(r.is_test_fixture, false) AS is_test_fixture,
         e.id AS event_id,
         e.external_id AS event_external_id,
         e.name AS event_name,
         q.total_cents AS quote_cents,
         p.id AS payment_id,
         p.amount_cents,
         p.status AS payment_status,
         p.stripe_checkout_session_id,
         p.updated_at AS paid_at,
         p.card_last4,
         p.card_brand,
         p.receipt_url,
         p.currency,
         p.refunded_cents,
         r.group_size,
         e.experience_category,
         r.drink_option,
         r.booking_kind,
         r.venue_confirmation_status,
         r.night_plan,
         r.area,
         cat.slug AS catalog_slug,
         e.included_copy AS event_included,
         e.extras_copy AS event_instructions,
         e.ends_at AS event_ends_at,
         e.image_url AS event_image_url,
         COALESCE(e.image_usage_verified, false) AS event_image_verified,
         e.image_attribution AS event_image_attribution,
         COALESCE(e.image_review_required, false) AS event_image_review_required,
         v.name AS venue_name,
         v.slug AS venue_slug,
         e.latitude AS event_latitude,
         e.longitude AS event_longitude,
         v.address AS venue_address,
         v.latitude AS venue_latitude,
         v.longitude AS venue_longitude,
         v.hero_photo_url AS venue_hero_photo,
         v.image_attribution AS venue_image_attribution,
         COALESCE(v.image_review_required, false) AS venue_image_review_required,
         w.display_name AS wingman_name,
         w.biography AS wingman_biography,
         w.photo_url AS wingman_photo_url,
         (w.verification_status = 'verified'
           AND w.suspended_at IS NULL
           AND COALESCE(w.public_hidden, false) = false) AS wingman_public,
         b.night_pass_code
  FROM booking_requests r
  LEFT JOIN bookings b ON b.request_id = r.id
  LEFT JOIN events e ON e.id = r.event_id
  LEFT JOIN venues v ON v.id = e.venue_id
  LEFT JOIN experience_catalog cat ON cat.id = r.catalog_id
  LEFT JOIN wingmen w ON w.id = COALESCE(b.wingman_id, r.assigned_wingman_id)
  LEFT JOIN LATERAL (
    SELECT total_cents FROM quotes
    WHERE request_id = r.id AND status = 'accepted'
    ORDER BY created_at DESC LIMIT 1
  ) q ON true
  LEFT JOIN LATERAL (
    SELECT id, amount_cents, status, stripe_checkout_session_id, updated_at,
           card_last4, card_brand, receipt_url, currency, refunded_cents
    FROM payments
    WHERE request_id = r.id
    ORDER BY created_at DESC LIMIT 1
  ) p ON true
`;

function mapRow(row: {
  id: string;
  booking_id: string | null;
  status: string;
  occasion: string;
  source: string;
  starts_at: string;
  created_at: string;
  is_test_fixture: boolean;
  event_id: string | null;
  event_external_id: string | null;
  event_name: string | null;
  quote_cents: number | null;
  payment_id: string | null;
  amount_cents: number | null;
  payment_status: string | null;
  stripe_checkout_session_id: string | null;
  paid_at: string | null;
  card_last4: string | null;
  card_brand: string | null;
  receipt_url: string | null;
  group_size: number | null;
  experience_category?: string | null;
  drink_option: string | null;
  booking_kind: string | null;
  venue_confirmation_status: string | null;
  night_plan: unknown;
  area: string | null;
  catalog_slug: string | null;
  event_ends_at: string | null;
  event_image_url: string | null;
  event_image_verified: boolean;
  event_image_attribution: string | null;
  event_image_review_required: boolean;
  venue_name: string | null;
  venue_slug: string | null;
  venue_address: string | null;
  venue_latitude: number | string | null;
  venue_longitude: number | string | null;
  event_latitude?: number | string | null;
  event_longitude?: number | string | null;
  venue_hero_photo: string | null;
  venue_image_attribution: string | null;
  venue_image_review_required: boolean;
  wingman_name: string | null;
  wingman_biography?: string | null;
  wingman_photo_url?: string | null;
  wingman_public?: boolean | null;
  night_pass_code: string | null;
  currency?: string | null;
  refunded_cents?: number | null;
  event_included?: string | null;
  event_instructions?: string | null;
}): AccountBookingRow {
  return {
    id: row.id,
    bookingId: row.booking_id,
    status: row.status,
    occasion: row.occasion,
    startsAt: row.starts_at,
    createdAt: row.created_at,
    isTestFixture: row.is_test_fixture,
    eventId: row.event_id,
    eventExternalId: row.event_external_id,
    eventName: row.event_name,
    source: row.source,
    quoteCents: row.quote_cents,
    paymentId: row.payment_id,
    amountCents: row.amount_cents,
    paymentStatus: row.payment_status,
    stripeCheckoutSessionId: row.stripe_checkout_session_id,
    paidAt: row.paid_at,
    last4: row.card_last4,
    brand: row.card_brand,
    receiptUrl: row.receipt_url,
    groupSize: row.group_size == null ? null : Number(row.group_size),
    experienceCategory: row.experience_category ?? null,
    drinkOption: row.drink_option,
    bookingKind: row.booking_kind,
    venueConfirmation: row.venue_confirmation_status,
    nightPlan: row.night_plan,
    catalogSlug: row.catalog_slug,
    area: row.area,
    endsAt: row.event_ends_at,
    eventImageUrl: row.event_image_url,
    eventImageVerified: Boolean(row.event_image_verified),
    eventImageAttribution: row.event_image_attribution,
    eventImageReviewRequired: Boolean(row.event_image_review_required),
    venueName: row.venue_name,
    venueSlug: row.venue_slug,
    venueAddress: row.venue_address,
    venueLatitude: finiteOrNull(row.venue_latitude),
    venueLongitude: finiteOrNull(row.venue_longitude),
    eventLatitude: finiteOrNull(row.event_latitude),
    eventLongitude: finiteOrNull(row.event_longitude),
    venueHeroPhoto: row.venue_hero_photo,
    venueImageAttribution: row.venue_image_attribution,
    venueImageReviewRequired: Boolean(row.venue_image_review_required),
    wingmanName: row.wingman_name,
    wingmanBiography: row.wingman_biography ?? null,
    wingmanPhotoUrl: row.wingman_photo_url ?? null,
    wingmanPublic: Boolean(row.wingman_public),
    nightPassCode: row.night_pass_code,
    currency: row.currency ?? null,
    refundedCents: row.refunded_cents == null ? null : Number(row.refunded_cents),
    eventIncluded: row.event_included ?? null,
    eventInstructions: row.event_instructions ?? null,
  };
}

function finiteOrNull(value: number | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Approved photo only: verified event image, never a flagged one. */
export function approvedEventImage(row: Pick<AccountBookingRow, "eventImageUrl" | "eventImageVerified" | "eventImageReviewRequired">): string | null {
  const url = row.eventImageUrl?.trim();
  return url && row.eventImageVerified && !row.eventImageReviewRequired ? url : null;
}

export function approvedVenuePhoto(row: Pick<AccountBookingRow, "venueHeroPhoto" | "venueImageReviewRequired">): string | null {
  const url = row.venueHeroPhoto?.trim();
  return url && !row.venueImageReviewRequired ? url : null;
}

export function toBookingView(row: AccountBookingRow): AccountBookingView {
  const charged = row.amountCents ?? row.quoteCents;
  const settled = bookingTermsAreSettled(row.status, row.paymentStatus);
  const purchased = readPurchasedTerms(row.nightPlan);
  const wingmanAuthorized = Boolean(row.wingmanPublic);
  return {
    id: row.id,
    bookingId: row.bookingId,
    status: row.status,
    title: row.eventName || row.occasion || "Night service",
    startsAt: row.startsAt,
    createdAt: row.createdAt,
    eventId: row.eventId,
    eventExternalId: row.eventExternalId,
    source: row.source,
    canBookAgain: true,
    amountCents: charged,
    testLabel: historyLabel(row.isTestFixture),
    paymentStatus: row.paymentStatus,
    last4: row.last4,
    brand: row.brand,
    receiptUrl: row.receiptUrl,
    paymentId: row.paymentId,
    paidAt: row.paidAt,
    venueName: row.venueName?.trim() || purchased?.venueName || (row.area && row.area !== "Miami" ? row.area : null),
    venueSlug: row.venueSlug,
    venueAddress: addressForCustomer(row.venueAddress, row.nightPlan),
    venueLatitude: row.venueLatitude,
    venueLongitude: row.venueLongitude,
    eventLatitude: row.eventLatitude ?? null,
    eventLongitude: row.eventLongitude ?? null,
    guestCount: displayedGuestCount({
      catalogSlug: row.catalogSlug,
      experienceCategory: row.experienceCategory,
      stored: row.groupSize,
      status: row.status,
      paymentStatus: row.paymentStatus,
    }),
    partySizeNote: unpaidPartyNote({
      catalogSlug: row.catalogSlug,
      experienceCategory: row.experienceCategory,
      stored: row.groupSize,
      status: row.status,
      paymentStatus: row.paymentStatus,
    }),
    catalogSlug: row.catalogSlug,
    bookingKind: row.bookingKind,
    venueConfirmation: row.venueConfirmation,
    imageUrl: approvedEventImage(row),
    imageAttribution: approvedEventImage(row) ? row.eventImageAttribution : approvedVenuePhoto(row) ? row.venueImageAttribution : null,
    venuePhoto: approvedVenuePhoto(row),
    wingmanName: row.wingmanName?.trim() || null,
    wingmanPhotoUrl: customerWingmanPhoto(row.id, row.wingmanPhotoUrl, wingmanAuthorized && Boolean(row.wingmanName?.trim())),
    wingmanBio: publicWingmanBio(row.wingmanBiography, wingmanAuthorized && Boolean(row.wingmanName?.trim())),
    drinkOption: row.drinkOption,
    area: row.area,
    endsAt: row.endsAt,
    nightPassCode: row.nightPassCode,
    currency: (row.currency || purchased?.currency || "usd").toLowerCase(),
    refundedCents: row.refundedCents ?? null,
    included: includedForCustomer(row.nightPlan, row.eventIncluded ?? null, settled),
    meetingInstructions: meetingInstructionsForCustomer(row.nightPlan) ?? (settled ? null : row.eventInstructions?.trim() || null),
    answers: customerNightPlanAnswers(row.nightPlan),
  };
}

export function isUpcomingBooking(item: AccountBookingView, now = Date.now()): boolean {
  const start = new Date(item.startsAt).getTime();
  if (Number.isNaN(start)) return false;
  return (
    (item.status === "paid" || item.status === "confirmed" || item.status === "in_progress") &&
    start >= now - 6 * 60 * 60 * 1000
  );
}

export async function listCustomerBookings(
  client: PoolClient,
  user: Pick<AuthUser, "id" | "email">,
): Promise<AccountBookingRow[]> {
  const showFixtures = includeTestFixturesInHistory(user.email);
  const result = await client.query({
    text: `${BOOKING_SELECT}
       WHERE r.customer_id = $1
         AND (COALESCE(r.is_test_fixture, false) = false OR $2)
       ORDER BY r.created_at DESC`,
    values: [user.id, showFixtures],
  });
  return result.rows.map(mapRow);
}

export async function getCustomerBooking(
  client: PoolClient,
  user: Pick<AuthUser, "id" | "email">,
  id: string,
): Promise<AccountBookingRow | null> {
  const showFixtures = includeTestFixturesInHistory(user.email);
  const result = await client.query({
    text: `${BOOKING_SELECT}
       WHERE r.customer_id = $1
         AND (r.id = $2 OR b.id = $2)
         AND (COALESCE(r.is_test_fixture, false) = false OR $3)
       LIMIT 1`,
    values: [user.id, id, showFixtures],
  });
  return result.rows[0] ? mapRow(result.rows[0]) : null;
}

export async function listCustomerInvoices(
  client: PoolClient,
  user: Pick<AuthUser, "id" | "email">,
): Promise<AccountBookingRow[]> {
  const rows = await listCustomerBookings(client, user);
  return rows.filter((row) =>
    hasPaidReceipt({
      paymentStatus: row.paymentStatus,
      amountCents: row.amountCents ?? row.quoteCents,
    }),
  );
}

export async function getCustomerReceipt(
  client: PoolClient,
  user: Pick<AuthUser, "id" | "email">,
  id: string,
): Promise<AccountBookingRow | null> {
  const showFixtures = includeTestFixturesInHistory(user.email);
  const result = await client.query({
    text: `${BOOKING_SELECT}
       WHERE r.customer_id = $1
         AND (r.id = $2 OR b.id = $2 OR p.id = $2)
         AND (COALESCE(r.is_test_fixture, false) = false OR $3)
       LIMIT 1`,
    values: [user.id, id, showFixtures],
  });
  const row = result.rows[0] ? mapRow(result.rows[0]) : null;
  if (!row) return null;
  if (
    !hasPaidReceipt({
      paymentStatus: row.paymentStatus,
      amountCents: row.amountCents ?? row.quoteCents,
    })
  ) {
    return null;
  }
  return row;
}

export async function listEmergencyContacts(
  client: PoolClient,
  userId: string,
): Promise<Array<{ id: string; name: string; phone: string | null; email: string | null }>> {
  const result = await client.query(
    "SELECT id, name, phone, email FROM trusted_contacts WHERE user_id = $1 ORDER BY created_at DESC",
    [userId],
  );
  return result.rows;
}

export async function getStripeCustomerId(
  client: PoolClient,
  userId: string,
): Promise<string | null> {
  const result = await client.query<{ stripe_customer_id: string | null }>(
    "SELECT stripe_customer_id FROM profiles WHERE id = $1",
    [userId],
  );
  return result.rows[0]?.stripe_customer_id ?? null;
}
