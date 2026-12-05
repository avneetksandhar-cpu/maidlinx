/**
 * Phase 3 admin bookings: manual create + edit. Server only.
 *
 * Never writes payments.status = 'paid'. Never invents Stripe payment. Reuses the same server
 * pricing, capacity and assignment helpers as checkout so admin bookings cannot bypass them.
 */
import type { PoolClient } from "pg";
import type { AuthUser } from "@/lib/auth/types";
import {
  OUTSIDE_PAYMENT_ACTION,
  bookingIsLocked,
  canAssignWingmanOnCreate,
  describeEdit,
  editTouchesLockedFields,
  initialStatusForPaymentState,
  manualStatusAllowed,
  resolveCreateAmount,
  validateCreateBooking,
  validateEditPatch,
  type AdminPaymentState,
  type CreateBookingInput,
} from "@/lib/bookings/admin";
import { VENUE_DEACTIVATED_MESSAGE, startIsInFuture, venueAcceptsBookings } from "@/lib/bookings/guard";
import { experienceSlugForNight } from "@/lib/catalog/match-experience";
import { fixedPartySize } from "@/lib/catalog/party-size";
import {
  experienceLineCharge,
  explicitListingPrice,
  hasStoredExperiencePrice,
  isAgreedSlug,
  resolveListingPriceCents,
} from "@/lib/catalog/pricing";
import { experienceLabel, platformTakeCents } from "@/lib/catalog/rules";
import { getCatalogById, getCatalogBySlug } from "@/lib/catalog/service";
import { NIGHTCLUB_DRINKS, type CartItemInput, type CatalogProduct } from "@/lib/catalog/types";
import { withUserContext } from "@/lib/db";
import { resolveEventPriceType } from "@/lib/events/phase2";
import { writeAudit } from "@/lib/marketplace/audit";
import { getPublicEvent } from "@/lib/marketplace/service";
import type { SpendBand } from "@/lib/marketplace/constants";
import { getSql } from "@/lib/neon";
import { assignWingmanAfterPay, lockRealCapacity } from "@/lib/orders/assign";

const ADMIN_TERMS =
  "Manual booking added by Wingman admin. Wingman Experience fare only. Extra drinks, bottles, food, upgrades, tables, or other purchases are separate. Payment is recorded separately from booking status.";

export class AdminBookingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function spendBandFor(cents: number): SpendBand {
  if (cents >= 500_000) return "band_5000_plus";
  if (cents >= 150_000) return "band_1500_5000";
  return "band_500_1500";
}

type ResolvedListing = {
  eventId: string | null;
  venueId: string | null;
  venueName: string | null;
  eventName: string | null;
  slug: string | null;
  product: CatalogProduct | null;
  /** Server line charge in cents for the given guest count, or null when no price is set. */
  serverCents: number | null;
  startsAt: string | null;
  label: string;
  area: string;
  maxGuests: number | null;
};

/** Server pricing + listing facts for an event, or a venue + agreed experience. */
export async function resolveAdminListing(args: {
  eventId: string | null;
  venueId: string | null;
  catalogSlug: string | null;
  guestCount: number;
  drinkOption?: string | null;
}): Promise<ResolvedListing> {
  const drink = args.drinkOption ?? null;
  if (args.eventId) {
    const event = await getPublicEvent(args.eventId);
    if (!event) throw new AdminBookingError("That event was not found.", 404);
    if (!venueAcceptsBookings(event.venue_directory_active, event.venue_not_archived)) {
      throw new AdminBookingError(VENUE_DEACTIVATED_MESSAGE, 409);
    }
    const adminCategory = event.experience_category ? String(event.experience_category) : null;
    const slug =
      (isAgreedSlug(adminCategory) ? adminCategory : null) ??
      (isAgreedSlug(args.catalogSlug) ? args.catalogSlug : null) ??
      experienceSlugForNight({
        venue: event.venue_name ? String(event.venue_name) : null,
        title: event.name ? String(event.name) : null,
        category: event.category ? String(event.category) : null,
        eventType: event.event_type ? String(event.event_type) : null,
        placeCategory: event.place_category ? String(event.place_category) : null,
      });
    const product = slug ? await getCatalogBySlug(slug) : null;
    const storedCents = event.experience_price_cents == null ? null : Number(event.experience_price_cents);
    const listingCents = slug
      ? resolveListingPriceCents({
          slug,
          experiencePriceCents: hasStoredExperiencePrice(storedCents) ? storedCents : null,
          catalogPriceCents: product && product.slug === slug ? product.priceCents : null,
          explicitOverride: explicitListingPrice(event.admin_locked_fields),
        })
      : null;
    const eventMaxGuests = event.max_guests == null ? null : Number(event.max_guests);
    const guests = fixedPartySize(slug) ?? args.guestCount;
    if (fixedPartySize(slug) == null && eventMaxGuests != null && guests > eventMaxGuests) {
      throw new AdminBookingError(
        `This experience allows at most ${eventMaxGuests} ${eventMaxGuests === 1 ? "guest" : "guests"} per booking.`,
        409,
      );
    }
    let serverCents: number | null = null;
    if (product && hasStoredExperiencePrice(listingCents)) {
      serverCents = experienceLineCharge(
        {
          slug: product.slug,
          priceCents: listingCents,
          priceType: resolveEventPriceType(event.price_type, product.priceType),
        },
        guests,
      ).lineCents;
    }
    const input = { drinkOption: drink } as CartItemInput;
    return {
      eventId: String(event.id),
      venueId: event.venue_id ? String(event.venue_id) : null,
      venueName: event.venue_name ? String(event.venue_name) : null,
      eventName: event.name ? String(event.name) : null,
      slug,
      product,
      serverCents,
      startsAt: event.starts_at ? new Date(String(event.starts_at)).toISOString() : null,
      label: product ? experienceLabel(product, input) : String(event.name ?? "Wingman Experience"),
      area: String(event.venue_name ?? "Miami"),
      maxGuests: eventMaxGuests,
    };
  }

  if (!args.venueId || !isAgreedSlug(args.catalogSlug)) {
    throw new AdminBookingError("Choose an event, or a venue and an experience.");
  }
  const venueRows = (await getSql()`
    SELECT id, name, directory_active, (archived_at IS NULL) AS not_archived
    FROM venues WHERE id = ${args.venueId}::uuid LIMIT 1
  `) as Array<{ id: string; name: string; directory_active: unknown; not_archived: unknown }>;
  const venue = venueRows[0];
  if (!venue) throw new AdminBookingError("That venue was not found.", 404);
  if (!venueAcceptsBookings(venue.directory_active, venue.not_archived)) {
    throw new AdminBookingError(VENUE_DEACTIVATED_MESSAGE, 409);
  }
  const product = await getCatalogBySlug(args.catalogSlug);
  if (!product || !product.active) throw new AdminBookingError("That experience is not available.", 409);
  const venueGuests = fixedPartySize(product.slug) ?? args.guestCount;
  if (fixedPartySize(product.slug) == null && product.maxGuests != null && venueGuests > product.maxGuests) {
    throw new AdminBookingError(`${product.name} is limited to ${product.maxGuests} guests.`, 409);
  }
  const cents = resolveListingPriceCents({
    slug: product.slug,
    catalogPriceCents: product.priceCents,
  });
  const serverCents = hasStoredExperiencePrice(cents)
    ? experienceLineCharge({ slug: product.slug, priceCents: cents, priceType: product.priceType }, venueGuests).lineCents
    : null;
  return {
    eventId: null,
    venueId: String(venue.id),
    venueName: String(venue.name),
    eventName: null,
    slug: product.slug,
    product,
    serverCents,
    startsAt: null,
    label: experienceLabel(product, { drinkOption: drink } as CartItemInput),
    area: String(venue.name || "Miami"),
    maxGuests: product.maxGuests,
  };
}

async function findCustomer(
  client: PoolClient,
  input: Pick<CreateBookingInput, "customerEmail" | "customerId">,
): Promise<{ id: string; email: string }> {
  const result = input.customerId
    ? await client.query<{ id: string; email: string }>(`SELECT id, email FROM auth_users WHERE id = $1::uuid LIMIT 1`, [input.customerId])
    : await client.query<{ id: string; email: string }>(`SELECT id, email FROM auth_users WHERE lower(email) = $1 LIMIT 1`, [input.customerEmail]);
  const row = result.rows[0];
  if (!row) throw new AdminBookingError("No customer account matches that email or user id. The customer must sign up first.", 404);
  return { id: String(row.id), email: String(row.email) };
}

export type CreateBookingResult = {
  requestId: string;
  orderId: string;
  passCode: string | null;
  status: string;
  paymentState: AdminPaymentState;
  totalCents: number;
  overridden: boolean;
  wingmanAssigned: boolean;
  hostName: string | null;
  wingmanSkipped: string | null;
};

/** Creates a booking_requests row (+ quote, order, items) for an existing customer. */
export async function createAdminBooking(admin: AuthUser, raw: unknown): Promise<CreateBookingResult> {
  const parsed = validateCreateBooking(raw);
  if (!parsed.ok) throw new AdminBookingError(parsed.error);
  const input = parsed.value;
  const rawBody = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const drinkRaw = rawBody.drinkOption == null ? null : String(rawBody.drinkOption).trim();
  if (drinkRaw && !(NIGHTCLUB_DRINKS as readonly string[]).includes(drinkRaw)) {
    throw new AdminBookingError("Drink must be Tequila, Vodka, or Cognac.");
  }

  const listing = await resolveAdminListing({
    eventId: input.eventId,
    venueId: input.venueId,
    catalogSlug: input.catalogSlug,
    guestCount: fixedPartySize(input.catalogSlug) ?? input.groupSize,
    drinkOption: drinkRaw,
  });
  const guests = fixedPartySize(listing.slug) ?? input.groupSize;
  const startsAt = input.startsAt ?? listing.startsAt;
  if (!startsAt) throw new AdminBookingError("This listing has no start time. Add one.");
  if (!startIsInFuture(new Date(startsAt))) throw new AdminBookingError("That time has already passed.");

  const amount = resolveCreateAmount({
    serverCents: listing.serverCents,
    overrideCents: input.amountCents,
    overrideReason: input.amountReason,
  });
  if (!amount.ok) throw new AdminBookingError(amount.error);

  // Stripe Pay Now re-prices from the catalog, so it needs an agreed experience with a server price.
  if (input.paymentState === "stripe_pending" && (!listing.product || listing.serverCents == null)) {
    throw new AdminBookingError("Stripe Pay Now needs an experience with a server price. Use pending or received_outside instead.", 409);
  }

  const status = initialStatusForPaymentState(input.paymentState);
  const kind = "wingman_experience" as const;

  return withUserContext(admin, async (client) => {
    const customer = await findCustomer(client, input);

    // Capacity: same helper as checkout (event capacity, nightclub guest list, max guests, 1-2 party).
    await lockRealCapacity(client);
    try {
      const { assertNightclubGuestList } = await import("@/lib/catalog/guest-list");
      await assertNightclubGuestList(customer.id, [
        { catalogSlug: listing.slug, eventId: listing.eventId, guestCount: guests, kind },
      ]);
    } catch (error) {
      throw new AdminBookingError(error instanceof Error ? error.message : "Capacity check failed.", 409);
    }

    const orderStatus = input.paymentState === "received_outside" ? "reserved" : "pending_payment";
    const itemStatus = orderStatus;
    const order = await client.query<{ id: string }>(
      `INSERT INTO orders (customer_id, status, total_cents) VALUES ($1, $2, $3) RETURNING id`,
      [customer.id, orderStatus, amount.totalCents],
    );
    const orderId = order.rows[0].id;

    const nightPlan = {
      kind,
      catalogSlug: listing.slug,
      drinkOption: drinkRaw,
      offerId: null,
      platformTakeCents: platformTakeCents(kind, amount.totalCents),
      adminCreated: true,
      adminCreatedBy: admin.id,
      paymentState: input.paymentState,
      adminNote: input.notes,
      amountOverride: amount.overridden
        ? { serverCents: listing.serverCents, overrideCents: amount.totalCents, reason: input.amountReason }
        : null,
    };

    const request = await client.query<{ id: string }>(
      `INSERT INTO booking_requests (
         customer_id, event_id, requested_wingman_id, assigned_wingman_id, source,
         occasion, atmosphere, area, starts_at, group_size, spend_band, special_requests,
         requested_services, night_goal, night_plan, status, offer_id, order_id, catalog_id,
         drink_option, booking_kind,
         service_scope_ack_at, code_of_conduct_ack_at, no_guarantees_ack_at
       ) VALUES (
         $1, $2, NULL, NULL, $3,
         $4, 'Wingman Experience', $5, $6::timestamptz, $7, $8::spend_band, NULL,
         ARRAY['hosted_experience']::text[], $3, $9::jsonb, $10::request_status, NULL, $11, $12,
         $13, $3,
         NULL, NULL, NULL
       )
       RETURNING id`,
      [
        customer.id,
        listing.eventId,
        kind,
        listing.label,
        listing.area,
        startsAt,
        guests,
        spendBandFor(amount.totalCents),
        JSON.stringify(nightPlan),
        status,
        orderId,
        listing.product?.id ?? null,
        drinkRaw,
      ],
    );
    const requestId = request.rows[0].id;

    const quote = await client.query<{ id: string }>(
      `INSERT INTO quotes (
         request_id, wingman_id, offer_id, subtotal_cents, service_fee_cents,
         taxes_cents, customer_fee_cents, total_cents, terms, status
       ) VALUES ($1, NULL, NULL, $2, 0, 0, 0, $2, $3, 'accepted')
       RETURNING id`,
      [requestId, amount.totalCents, ADMIN_TERMS],
    );

    await client.query(
      `INSERT INTO order_items (
         order_id, request_id, kind, catalog_id, event_id, offer_id, drink_option,
         guest_count, unit_price_cents, venue_name, experience_name, starts_at, status
       ) VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, $8, $9, $10, $11::timestamptz, $12)`,
      [
        orderId,
        requestId,
        kind,
        listing.product?.id ?? null,
        listing.eventId,
        drinkRaw,
        guests,
        amount.totalCents,
        listing.venueName,
        listing.label,
        startsAt,
        itemStatus,
      ],
    );

    let passCode: string | null = null;
    if (input.paymentState === "received_outside") {
      passCode = `WM-${requestId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
      await client.query(
        `INSERT INTO bookings (request_id, quote_id, customer_id, wingman_id, event_id, status, night_pass_code, confirmed_at)
         VALUES ($1, $2, $3, NULL, $4, 'awaiting_wingman_assignment', $5, now())
         ON CONFLICT (request_id) DO NOTHING`,
        [requestId, quote.rows[0].id, customer.id, listing.eventId, passCode],
      );
    }

    await client.query(
      `INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
       VALUES ($1, $2, 'create', $3)`,
      [requestId, admin.id, `${input.reason} | payment_state=${input.paymentState}${input.notes ? ` | note: ${input.notes}` : ""}`],
    );
    if (amount.overridden) {
      await client.query(
        `INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
         VALUES ($1, $2, 'amount_override', $3)`,
        [
          requestId,
          admin.id,
          `server=${listing.serverCents ?? "none"} override=${amount.totalCents} reason: ${input.amountReason}`,
        ],
      );
    }
    if (input.paymentState === "received_outside") {
      // An admin attestation only. No payments row is written, so payment status is NOT paid.
      await client.query(
        `INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
         VALUES ($1, $2, $3, $4)`,
        [requestId, admin.id, OUTSIDE_PAYMENT_ACTION, `Payment received outside Stripe. ${input.reason}`],
      );
    }
    await writeAudit(client, {
      actorId: admin.id,
      entityType: "booking_request",
      entityId: requestId,
      action: "admin_create_booking",
      toState: status,
      payload: {
        paymentState: input.paymentState,
        totalCents: amount.totalCents,
        overridden: amount.overridden,
        stripePaidWritten: false,
      },
    });

    let wingmanAssigned = false;
    let hostName: string | null = null;
    let wingmanSkipped: string | null = null;
    if (input.wingmanId) {
      if (!canAssignWingmanOnCreate(input.paymentState)) {
        wingmanSkipped = "Left unassigned: a Wingman can only be assigned after payment is received outside Stripe or paid through Stripe.";
      } else {
        const assigned = await assignWingmanAfterPay(client, {
          requestId,
          wingmanId: input.wingmanId,
          actorId: admin.id,
        });
        if (assigned.ok) {
          wingmanAssigned = true;
          hostName = assigned.hostName;
        }
      }
    }

    return {
      requestId,
      orderId,
      passCode,
      status: wingmanAssigned ? "wingman_assigned" : status,
      paymentState: input.paymentState,
      totalCents: amount.totalCents,
      overridden: amount.overridden,
      wingmanAssigned,
      hostName,
      wingmanSkipped,
    };
  });
}

export type EditBookingResult = {
  ok: true;
  changed: string;
  warnings: string[];
  status: string;
  hostName: string | null;
  wingmanChanged: boolean;
  meetingChanged: boolean;
  meetingInstructions: string | null;
};

/** PATCH helper. Never alters payments.amount_cents. */
export async function editAdminBooking(admin: AuthUser, requestId: string, raw: unknown): Promise<EditBookingResult> {
  return withUserContext(admin, async (client) => {
    const current = await client.query<{
      id: string;
      status: string;
      customer_id: string;
      event_id: string | null;
      starts_at: Date | string;
      group_size: number;
      assigned_wingman_id: string | null;
      catalog_id: string | null;
      night_plan: Record<string, unknown> | null;
      stripe_paid: boolean;
      refunded_cents: number | null;
      quote_id: string | null;
      quote_cents: number | null;
      order_id: string | null;
    }>(
      `SELECT r.id, r.status, r.customer_id, r.event_id, r.starts_at, r.group_size, r.assigned_wingman_id,
              r.catalog_id, r.night_plan, r.order_id,
              EXISTS (SELECT 1 FROM payments p WHERE p.request_id = r.id AND p.status IN ('paid', 'partially_refunded', 'refunded')) AS stripe_paid,
              (SELECT COALESCE(SUM(p.refunded_cents), 0)::int FROM payments p WHERE p.request_id = r.id) AS refunded_cents,
              q.id AS quote_id, q.total_cents AS quote_cents
       FROM booking_requests r
       LEFT JOIN LATERAL (
         SELECT id, total_cents FROM quotes WHERE request_id = r.id ORDER BY created_at DESC LIMIT 1
       ) q ON true
       WHERE r.id = $1::uuid AND COALESCE(r.is_test_fixture, false) = false
       FOR UPDATE OF r`,
      [requestId],
    );
    const row = current.rows[0];
    if (!row) throw new AdminBookingError("Booking not found.", 404);

    const parsed = validateEditPatch(raw, { paid: row.stripe_paid, currentGroupSize: Number(row.group_size) });
    if (!parsed.ok) throw new AdminBookingError(parsed.error);
    const patch = parsed.value;
    const warnings: string[] = [];

    if (bookingIsLocked(row.status) && editTouchesLockedFields(patch)) {
      throw new AdminBookingError(`A ${row.status} booking can only have notes and contact details edited.`, 409);
    }

    const outside = await client.query<{ id: string }>(
      `SELECT id FROM booking_admin_actions WHERE request_id = $1::uuid AND action = $2 LIMIT 1`,
      [requestId, OUTSIDE_PAYMENT_ACTION],
    );
    const outsidePaymentRecorded = outside.rows.length > 0;

    // Status (limited machine).
    let nextStatus = row.status;
    if (patch.status !== undefined && patch.status !== row.status) {
      const gate = manualStatusAllowed({
        from: row.status,
        to: patch.status,
        outsidePaymentRecorded,
        stripePaid: row.stripe_paid,
      });
      if (!gate.ok) throw new AdminBookingError(gate.error, 409);
      nextStatus = patch.status;
    }

    const startChanged = patch.startsAt !== undefined && new Date(patch.startsAt).getTime() !== new Date(row.starts_at).getTime();
    const sizeChanged = patch.groupSize !== undefined && patch.groupSize !== Number(row.group_size);
    const nextStart = startChanged ? (patch.startsAt as string) : new Date(row.starts_at).toISOString();
    const nextSize = sizeChanged ? (patch.groupSize as number) : Number(row.group_size);

    if (startChanged && !startIsInFuture(new Date(nextStart))) {
      throw new AdminBookingError("That time has already passed.", 409);
    }

    // Re-validate capacity when guests grow. Current seats already count this booking, so check the delta.
    if (sizeChanged || startChanged) {
      await lockRealCapacity(client);
    }
    if (sizeChanged && nextSize > Number(row.group_size) && row.event_id) {
      let slug: string | null = null;
      if (row.catalog_id) slug = (await getCatalogById(row.catalog_id))?.slug ?? null;
      try {
        const { assertNightclubGuestList } = await import("@/lib/catalog/guest-list");
        await assertNightclubGuestList(row.customer_id, [
          { catalogSlug: slug, eventId: row.event_id, guestCount: nextSize - Number(row.group_size), kind: "wingman_experience" },
        ]);
      } catch (error) {
        throw new AdminBookingError(error instanceof Error ? error.message : "Capacity check failed.", 409);
      }
    }
    if (sizeChanged && row.event_id) {
      const ev = await client.query<{ max_guests: number | null }>(`SELECT max_guests FROM events WHERE id = $1::uuid`, [row.event_id]);
      const max = ev.rows[0]?.max_guests == null ? null : Number(ev.rows[0].max_guests);
      if (max != null && nextSize > max) {
        throw new AdminBookingError(`This experience allows at most ${max} ${max === 1 ? "guest" : "guests"} per booking.`, 409);
      }
    }

    // A time change must not double-book the assigned Wingman.
    if (startChanged && row.assigned_wingman_id) {
      const clash = await client.query(
        `SELECT 1 FROM booking_requests
         WHERE assigned_wingman_id = $1::uuid AND id <> $2::uuid
           AND status IN ('wingman_assigned', 'confirmed', 'paid', 'in_progress', 'awaiting_wingman_assignment')
           AND starts_at = $3::timestamptz
         LIMIT 1`,
        [row.assigned_wingman_id, requestId, nextStart],
      );
      if (clash.rows.length > 0) {
        throw new AdminBookingError("That Wingman already has a booking at the new time.", 409);
      }
    }

    // Price handling. Paid bookings never change payments.amount_cents or the quote silently.
    const overrideInPlan = Boolean(row.night_plan && (row.night_plan as Record<string, unknown>).amountOverride);
    if (sizeChanged) {
      if (row.stripe_paid) {
        warnings.push(
          `Guests changed on a paid booking. The Stripe payment (${row.quote_cents ?? 0} cents quoted) was NOT altered. Reason on file: ${patch.paidChangeReason}. Issue a refund or collect the difference outside this edit.`,
        );
      } else if (overrideInPlan) {
        warnings.push("Guests changed. This booking has an admin price override, so the quote was left as-is. Review the amount.");
      } else if (row.quote_id && row.catalog_id && row.event_id) {
        const product = await getCatalogById(row.catalog_id);
        if (product) {
          const listing = await resolveAdminListing({
            eventId: row.event_id,
            venueId: null,
            catalogSlug: product.slug,
            guestCount: nextSize,
          });
          if (listing.serverCents != null && listing.serverCents !== Number(row.quote_cents)) {
            const delta = listing.serverCents - Number(row.quote_cents ?? 0);
            await client.query(`UPDATE quotes SET total_cents = $2, subtotal_cents = $2, updated_at = now() WHERE id = $1`, [
              row.quote_id,
              listing.serverCents,
            ]);
            await client.query(`UPDATE order_items SET unit_price_cents = $2, guest_count = $3 WHERE request_id = $1`, [
              requestId,
              listing.serverCents,
              nextSize,
            ]);
            if (row.order_id) {
              await client.query(
                `UPDATE orders SET total_cents = GREATEST(1, total_cents + $2), updated_at = now() WHERE id = $1`,
                [row.order_id, delta],
              );
            }
            warnings.push(`Quote re-priced to ${listing.serverCents} cents for ${nextSize} guest${nextSize === 1 ? "" : "s"} (server pricing).`);
          } else {
            await client.query(`UPDATE order_items SET guest_count = $2 WHERE request_id = $1`, [requestId, nextSize]);
          }
        }
      } else {
        await client.query(`UPDATE order_items SET guest_count = $2 WHERE request_id = $1`, [requestId, nextSize]);
      }
    }
    if (row.stripe_paid && startChanged) {
      warnings.push(`Time changed on a paid booking. Reason on file: ${patch.paidChangeReason}. Payment unchanged.`);
    }

    // Row update.
    const nextPlan: Record<string, unknown> = { ...(row.night_plan ?? {}) };
    if (patch.internalNote !== undefined) nextPlan.adminNote = patch.internalNote;
    const previousMeeting = typeof nextPlan.meetingInstructions === "string" ? nextPlan.meetingInstructions : null;
    if (patch.meetingInstructions !== undefined) {
      if (patch.meetingInstructions) nextPlan.meetingInstructions = patch.meetingInstructions;
      else delete nextPlan.meetingInstructions;
    }
    const nextMeeting = typeof nextPlan.meetingInstructions === "string" ? nextPlan.meetingInstructions : null;
    const meetingChanged = patch.meetingInstructions !== undefined && nextMeeting !== previousMeeting;
    nextPlan.lastAdminEditBy = admin.id;
    await client.query(
      `UPDATE booking_requests
       SET starts_at = $2::timestamptz,
           group_size = $3,
           special_requests = CASE WHEN $4::boolean THEN $5 ELSE special_requests END,
           night_plan = $6::jsonb,
           status = $7::request_status,
           updated_at = now()
       WHERE id = $1::uuid`,
      [
        requestId,
        nextStart,
        nextSize,
        patch.specialRequests !== undefined,
        patch.specialRequests ?? null,
        JSON.stringify(nextPlan),
        nextStatus,
      ],
    );
    if (startChanged) {
      await client.query(`UPDATE order_items SET starts_at = $2::timestamptz WHERE request_id = $1`, [requestId, nextStart]);
      await client.query(`UPDATE booking_slots SET slot_start = $2::timestamptz, updated_at = now() WHERE request_id = $1`, [
        requestId,
        nextStart,
      ]);
    }
    if (nextStatus === "cancelled" && row.status !== "cancelled") {
      await client.query(`UPDATE booking_slots SET status = 'cancelled_admin', updated_at = now() WHERE request_id = $1`, [requestId]);
    }

    // Wingman assignment through the existing gate (paid or outside-payment recorded).
    let hostName: string | null = null;
    let wingmanChanged = false;
    if (patch.assignedWingmanId !== undefined) {
      if (patch.assignedWingmanId === null) {
        if (row.assigned_wingman_id) {
          if (row.status !== "wingman_assigned") {
            throw new AdminBookingError("Only a Wingman assigned and not yet confirmed can be unassigned. Reassign instead.", 409);
          }
          await client.query(
            `UPDATE booking_requests SET assigned_wingman_id = NULL, status = 'awaiting_wingman_assignment', updated_at = now() WHERE id = $1::uuid`,
            [requestId],
          );
          nextStatus = "awaiting_wingman_assignment";
          wingmanChanged = true;
        }
      } else if (patch.assignedWingmanId !== row.assigned_wingman_id || row.status !== "wingman_assigned") {
        try {
          const assigned = await assignWingmanAfterPay(client, {
            requestId,
            wingmanId: patch.assignedWingmanId,
            actorId: admin.id,
          });
          if (assigned.ok) {
            hostName = assigned.hostName;
            nextStatus = "wingman_assigned";
            wingmanChanged = true;
          }
        } catch (error) {
          throw new AdminBookingError(error instanceof Error ? error.message : "That Wingman could not be assigned.", 409);
        }
      }
    }

    if (wingmanChanged && row.status === "confirmed" && nextStatus === "wingman_assigned") {
      warnings.push("Reassigning a confirmed booking moves it back to Wingman assigned. Confirm it again once ready.");
    }

    // Customer contact (profiles). Display name and phone only.
    if (patch.customerName !== undefined || patch.customerPhone !== undefined) {
      await client.query(
        `UPDATE profiles
         SET display_name = COALESCE($2, display_name),
             phone = COALESCE($3, phone),
             updated_at = now()
         WHERE id = $1::uuid`,
        [row.customer_id, patch.customerName ?? null, patch.customerPhone ?? null],
      );
      warnings.push("Customer name / phone updated on their profile.");
    }

    const summary = describeEdit(patch);
    await client.query(
      `INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
       VALUES ($1, $2, 'edit', $3)`,
      [
        requestId,
        admin.id,
        `${patch.reason} | ${summary}${patch.paidChangeReason ? ` | paid-change: ${patch.paidChangeReason}` : ""}`,
      ],
    );
    await writeAudit(client, {
      actorId: admin.id,
      entityType: "booking_request",
      entityId: requestId,
      action: "admin_edit_booking",
      fromState: row.status,
      toState: nextStatus,
      payload: { changes: summary, paymentsAmountAltered: false, paid: row.stripe_paid },
    });

    return {
      ok: true,
      changed: summary,
      warnings,
      status: nextStatus,
      hostName,
      wingmanChanged,
      meetingChanged,
      meetingInstructions: nextMeeting,
    };
  });
}
