import type { AuthUser } from "@/lib/auth/types";
import { expandCartItems } from "@/lib/cart/expand";
import {
  experienceLineCharge,
  explicitListingPrice,
  hasStoredExperiencePrice,
  isAgreedSlug,
  normalizeStripeCurrency,
  resolveListingPriceCents,
} from "@/lib/catalog/pricing";
import { fixedPartySize, normalizePartyItem } from "@/lib/catalog/party-size";
import { experienceLabel, platformTakeCents, validateCartItem } from "@/lib/catalog/rules";
import { getCatalogBySlug } from "@/lib/catalog/service";
import type { CartItemInput, PricedCartItem } from "@/lib/catalog/types";
import { withUserContext } from "@/lib/db";
import { experienceSlugForNight } from "@/lib/catalog/match-experience";
import { eventAllowsConfirmedCheckout } from "@/lib/events/booking";
import { readSchedule, resolveCheckoutStart } from "@/lib/events/availability";
import { formatInTimeZone } from "@/lib/events/timezone";
import { slotDemandForEvents } from "@/lib/events/availability-store";
import { resolveEventPriceType } from "@/lib/events/phase2";
import { VENUE_DEACTIVATED_MESSAGE, venueAcceptsBookings } from "@/lib/bookings/guard";
import { writeAudit } from "@/lib/marketplace/audit";
import type { SpendBand } from "@/lib/marketplace/constants";
import { offerIsBookable } from "@/lib/marketplace/offers";
import { getPublicEvent, listBookableOffers } from "@/lib/marketplace/service";
import { buildCheckoutConsentRecord, CHECKOUT_TERMS_VERSION } from "@/lib/orders/terms";
import { assertServerPrice } from "@/lib/payments/checkout-guard";
import { readStripeEnv } from "@/lib/payments/env";
import { getStripeClient } from "@/services/stripe";
import { priceVenueBooking, venueIdFromBooking } from "@/lib/venues/open-booking";

const EXPERIENCE_TERMS =
  "This is a Wingman Experience, not a VIP table. Extra drinks, bottles, food, upgrades, tables, or other purchases are separate. Your Wingman is assigned after payment.";
const VIP_TERMS =
  "This is a VIP table reservation at the listed table price. Platform take is 10% of the table. Extra purchases at the venue are separate.";

function spendBandFor(cents: number): SpendBand {
  if (cents >= 500_000) return "band_5000_plus";
  if (cents >= 150_000) return "band_1500_5000";
  return "band_500_1500";
}

export async function priceCartItems(items: CartItemInput[]): Promise<PricedCartItem[]> {
  if (items.length === 0) throw new Error("Your cart is empty.");
  const priced: PricedCartItem[] = [];

  for (const rawItem of items) {
    const item = normalizePartyItem(rawItem).item;
    if (item.kind === "wingman_experience") {
      const poolParty = item.catalogSlug === "pool_party";
      const product =
        (await getCatalogBySlug(item.catalogSlug ?? "")) ??
        (poolParty
          ? {
              id: "pool_party",
              slug: "pool_party",
              kind: "wingman_experience" as const,
              name: "Pool Party",
              priceCents: 0,
              priceType: "per_booking" as const,
              includedCopy: "",
              extrasCopy: "",
              drinkOptions: [],
              maxGuests: 2,
              active: true,
              sortOrder: 0,
            }
          : null);
      const error = validateCartItem(item, product);
      if (error || !product) throw new Error(error ?? "That experience is not available.");
      if (!isAgreedSlug(product.slug) && product.slug !== "pool_party") {
        throw new Error("That experience category cannot be checked out.");
      }
      if (item.timezone && item.timezone !== "America/New_York") {
        throw new Error("Bookings use Miami time.");
      }
      if (venueIdFromBooking(item.eventId)) {
        priced.push(await priceVenueBooking(item, product.slug));
        continue;
      }
      if (!item.eventId) {
        throw new Error("Checkout is hidden until an admin sets a real price for this experience.");
      }
      const event = await getPublicEvent(item.eventId);
      if (!event) throw new Error("That night is no longer listed.");
      if (!venueAcceptsBookings(event.venue_directory_active, event.venue_not_archived)) {
        throw new Error(VENUE_DEACTIVATED_MESSAGE);
      }
      if (String(event.booking_status_note ?? "").startsWith("BOOKINGS_PAUSED")) {
        throw new Error("New bookings are paused for this event.");
      }
      const storedCents = event.experience_price_cents == null ? null : Number(event.experience_price_cents);
      const adminCategory = event.experience_category ? String(event.experience_category) : null;
      const listingIsPoolParty = adminCategory === "pool_party" || product.slug === "pool_party";
      const slug = listingIsPoolParty
        ? "pool_party"
        : (isAgreedSlug(adminCategory) ? adminCategory : null) ??
          experienceSlugForNight({
            venue: event.venue_name ? String(event.venue_name) : null,
            title: event.name ? String(event.name) : null,
            category: event.category ? String(event.category) : null,
            eventType: event.event_type ? String(event.event_type) : null,
            placeCategory: event.place_category ? String(event.place_category) : null,
          });
      const listingCents = resolveListingPriceCents({
        slug,
        experiencePriceCents: hasStoredExperiencePrice(storedCents) ? storedCents : null,
        // Pool Party has no catalog fare. Other categories may use the admin catalog price.
        catalogPriceCents: slug === "pool_party" ? null : product.slug === slug ? product.priceCents : null,
        explicitOverride: explicitListingPrice(event.admin_locked_fields),
      });
      if (!hasStoredExperiencePrice(listingCents)) {
        throw new Error("Checkout is hidden until an admin sets a real price for this experience.");
      }
      const confirmed = eventAllowsConfirmedCheckout({
        bookingStatus: String(event.booking_status ?? ""),
        discoveryStatus: String(event.discovery_status ?? ""),
        bookable: Boolean(event.has_bookable_offer),
        reservationStatus: event.reservation_status ? String(event.reservation_status) : null,
        importStatus: event.import_status ? String(event.import_status) : "approved",
        startsAt: event.starts_at ? String(event.starts_at) : null,
        bookingCutoffAt: event.booking_cutoff_at ? String(event.booking_cutoff_at) : null,
        capacity: event.capacity == null ? null : Number(event.capacity),
        experiencePriceCents: listingCents,
        venue: event.venue_name ? String(event.venue_name) : null,
        title: event.name ? String(event.name) : null,
        category: event.experience_category
          ? String(event.experience_category)
          : event.category
            ? String(event.category)
            : null,
        eventType: event.event_type ? String(event.event_type) : null,
        placeCategory: event.place_category ? String(event.place_category) : null,
      });
      if (!confirmed) {
        throw new Error("This night cannot be checked out right now.");
      }
      if (slug && product.slug !== slug) {
        throw new Error("That experience does not match this night’s category.");
      }
      // Listing price_type (events.price_type) beats the catalog product price type when set.
      const eventMaxGuests = event.max_guests == null ? null : Number(event.max_guests);
      const fixedGuests = fixedPartySize(listingIsPoolParty ? "pool_party" : slug);
      if (fixedGuests == null && eventMaxGuests != null && item.guestCount > eventMaxGuests) {
        throw new Error(
          `This experience allows at most ${eventMaxGuests} ${eventMaxGuests === 1 ? "guest" : "guests"} per booking.`,
        );
      }
      const charge = experienceLineCharge(
        {
          slug: listingIsPoolParty ? "pool_party" : product.slug,
          priceCents: listingCents,
          priceType: listingIsPoolParty ? "per_booking" : resolveEventPriceType(event.price_type, product.priceType),
        },
        item.guestCount,
      );
      assertServerPrice({
        quoteTotalCents: charge.lineCents,
        clientAmountCents: item.clientAmountCents ?? null,
      });
      const eventStartsAt = (() => {
        if (!event.starts_at) return null;
        const parsed = new Date(String(event.starts_at));
        return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
      })();
      const clientStartsAt = (() => {
        const raw = item.startsAt?.trim();
        if (!raw) return null;
        const parsed = new Date(raw);
        return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
      })();
      const saved = readSchedule(event.availability_rules) ?? readSchedule(event.availability);
      const enabled = saved?.slots.filter((slot) => slot.enabled) ?? [];
      // Missing availability JSON is optional. Only a saved schedule with booking turned on is enforced.
      const enforceSaved = saved?.bookingEnabled === true;
      let savedAvailability = null;
      if (enforceSaved) {
        if (enabled.length === 0) throw new Error("No slots have been released for this experience.");
        savedAvailability = { bookingEnabled: true, slots: enabled };
      }
      const soldByKey =
        savedAvailability == null
          ? {}
          : ((await slotDemandForEvents([String(event.id)]))[String(event.id)] ?? {});
      const chosen = resolveCheckoutStart({
        availability: savedAvailability,
        eventStartsAt,
        clientStartsAt,
        guestCount: item.guestCount,
        soldByKey,
      });
      if (!chosen.ok) throw new Error(chosen.error);
      if (String(event.schedule_status ?? "") === "cancelled") {
        throw new Error("This event was cancelled. Choose another date or experience.");
      }
      const officialFeed = ["ticketmaster", "predicthq", "eventbrite"].includes(String(event.source_slug ?? ""));
      if (!officialFeed && chosen.startsAt && event.venue_id && slug !== "yacht") {
        try {
          const { readHoursBook } = await import("@/lib/places/schedule-store");
          const { describeHours } = await import("@/lib/places/hours");
          const book = await readHoursBook(String(event.venue_id));
          if (book.known) {
            const date = formatInTimeZone(new Date(chosen.startsAt)).date;
            const view = describeHours({
              regular: book.regular,
              current: book.current,
              date,
              businessStatus: book.businessStatus,
            });
            if (view.kind === "closed") {
              throw new Error("That date is closed at the venue. Choose another date or experience.");
            }
          }
        } catch (error) {
          if (error instanceof Error && error.message.startsWith("That date is closed")) throw error;
        }
      }
      priced.push({
        ...item,
        // Saved schedule wins. With no schedule, the listing start is used and never invented.
        startsAt: chosen.startsAt,
        venueName: item.venueName?.trim() || (event.venue_name ? String(event.venue_name) : null),
        catalogId: product.id,
        unitPriceCents: charge.lineCents,
        currency: normalizeStripeCurrency(
          event.experience_currency ? String(event.experience_currency) : "usd",
        ),
        experienceName: product.name,
        label: experienceLabel(product, item),
      });
      continue;
    }

    const error = validateCartItem(item, null);
    if (error) throw new Error(error);
    if (!item.offerId || !item.eventId) {
      throw new Error("VIP tables are only available when a real table is bookable.");
    }
    const vipEvent = await getPublicEvent(item.eventId);
    if (!vipEvent) throw new Error("That night is no longer listed.");
    if (!venueAcceptsBookings(vipEvent.venue_directory_active, vipEvent.venue_not_archived)) {
      throw new Error(VENUE_DEACTIVATED_MESSAGE);
    }
    const offers = await listBookableOffers(item.eventId);
    const offer = offers.find((row) => String(row.id) === item.offerId);
    if (!offer) throw new Error("That VIP table is no longer bookable.");
    const bookable = offerIsBookable({
      wingmanStatus: String(offer.verification_status ?? "") as "verified",
      operatorApproved: Boolean(offer.operator_approved),
      expiresAt: offer.expires_at ? String(offer.expires_at) : null,
      inventoryQuantity: Number(offer.inventory_quantity ?? 0),
      serviceType: offer.service_type ? String(offer.service_type) : null,
      terms: offer.terms ? String(offer.terms) : null,
      serviceFeeCents: offer.service_fee_cents == null ? null : Number(offer.service_fee_cents),
    });
    if (!bookable) throw new Error("That VIP table is no longer bookable.");
    const tableCents = Number(offer.minimum_spend_cents ?? 0);
    const feeCents = Number(offer.service_fee_cents ?? 0);
    const taxCents = Number(offer.taxes_and_fees_cents ?? 0);
    const total = tableCents + feeCents + taxCents;
    if (total < 1) throw new Error("That VIP table does not have a price yet.");
    priced.push({
      ...item,
      catalogId: null,
      unitPriceCents: total,
      currency: "usd",
      label: String(offer.table_package_name || item.experienceName || "VIP Table"),
    });
  }

  return priced;
}

/** Stable key so pending Stripe sessions are reused only for the same cart lines. */
export function cartCheckoutFingerprint(items: Array<{
  kind: string;
  catalogSlug?: string | null;
  eventId?: string | null;
  offerId?: string | null;
  drinkOption?: string | null;
  guestCount: number;
  unitPriceCents: number;
  startsAt?: string | null;
}>): string {
  return items
    .map((item) =>
      [
        item.kind,
        item.catalogSlug ?? "",
        item.eventId ?? "",
        item.offerId ?? "",
        item.drinkOption ?? "",
        String(item.guestCount),
        String(item.unitPriceCents),
        item.startsAt ?? "",
      ].join(":"),
    )
    .sort()
    .join("|");
}

export async function checkoutCart(
  user: AuthUser,
  items: CartItemInput[],
  _locale?: string,
  consent?: { termsVersion: string; acceptedAt: Date },
) {
  const env = readStripeEnv();
  if (!env.ok) {
    throw new Error("Payment is not available right now.");
  }

  if (!consent || consent.termsVersion !== CHECKOUT_TERMS_VERSION) {
    throw new Error("Check every Terms & Conditions item before you pay.");
  }

  const priced = await priceCartItems(expandCartItems(items));
  const totalCents = priced.reduce((sum, item) => sum + item.unitPriceCents, 0);
  const fingerprint = cartCheckoutFingerprint(priced);
  const termsAcceptedAt = consent.acceptedAt;
  const termsVersion = consent.termsVersion;
  const termsConsent = buildCheckoutConsentRecord(termsAcceptedAt);

  return withUserContext(user, async (client) => {
    const existing = await client.query<{ id: string; stripe_checkout_session_id: string | null }>(
      `SELECT id, stripe_checkout_session_id
       FROM orders
       WHERE customer_id = $1
         AND status = 'pending_payment'
         AND total_cents = $2
         AND terms_version = $3
         AND created_at > now() - interval '15 minutes'
         AND stripe_checkout_session_id IS NOT NULL
       ORDER BY created_at DESC
       LIMIT 5`,
      [user.id, totalCents, termsVersion],
    );
    const stripe = getStripeClient();
    for (const row of existing.rows) {
      if (!row.stripe_checkout_session_id) continue;
      try {
        const session = await stripe.checkout.sessions.retrieve(row.stripe_checkout_session_id);
        if (
          session.status === "open" &&
          session.url &&
          session.metadata?.cartFingerprint === fingerprint
        ) {
          // Refresh consent audit on reuse so timestamps match this pay attempt.
          await client.query(
            `UPDATE orders
             SET terms_accepted_at = $2::timestamptz,
                 terms_version = $3,
                 terms_consent = $4::jsonb,
                 updated_at = now()
             WHERE id = $1`,
            [row.id, termsAcceptedAt.toISOString(), termsVersion, JSON.stringify(termsConsent)],
          );
          return {
            orderId: row.id,
            url: session.url,
            id: session.id,
            totalCents,
            requestIds: [],
            reused: true,
          };
        }
      } catch {
        // Try the next candidate or create a fresh session.
      }
    }

    // Block overbooking (per-event capacity, nightclub venue-night list, max guests).
    const { assertNightclubGuestList } = await import("@/lib/catalog/guest-list");
    await assertNightclubGuestList(
      user.id,
      priced.map((row) => ({
        catalogSlug: row.catalogSlug,
        eventId: row.eventId,
        guestCount: row.guestCount,
        kind: row.kind,
      })),
    );

    const order = await client.query<{ id: string }>(
      `INSERT INTO orders (customer_id, status, total_cents, terms_accepted_at, terms_version, terms_consent)
       VALUES ($1, 'pending_payment', $2, $3::timestamptz, $4, $5::jsonb)
       RETURNING id`,
      [user.id, totalCents, termsAcceptedAt.toISOString(), termsVersion, JSON.stringify(termsConsent)],
    );
    const orderId = order.rows[0].id;
    const created: Array<{ requestId: string; quoteId: string; item: PricedCartItem }> = [];

    for (const item of priced) {
      const startsAt = item.startsAt?.trim();
      if (!startsAt) throw new Error("This night does not have a bookable time.");
      const storedEventId = item.eventId && /^[0-9-a-f-]{36}$/i.test(item.eventId) ? item.eventId : null;
      const occasion = item.label;
      const atmosphere = item.kind === "vip_table" ? "VIP table" : "Wingman Experience";
      const area = item.venueName?.trim() || "Miami";
      const miami = formatInTimeZone(new Date(startsAt));
      let purchasedIncluded: string | null = null;
      let purchasedInstructions: string | null = null;
      let purchasedAddress: string | null = null;
      let purchasedVenue = item.venueName?.trim() || null;
      if (storedEventId) {
        const snap = await client.query<{
          included_copy: string | null;
          extras_copy: string | null;
          address: string | null;
          venue_name: string | null;
        }>(
          `SELECT e.included_copy, e.extras_copy, v.address, v.name AS venue_name
           FROM events e
           LEFT JOIN venues v ON v.id = e.venue_id
           WHERE e.id = $1::uuid`,
          [storedEventId],
        );
        const snapRow = snap.rows[0];
        if (snapRow) {
          purchasedIncluded = snapRow.included_copy?.trim() || null;
          purchasedInstructions = snapRow.extras_copy?.trim() || null;
          purchasedAddress = snapRow.address?.trim() || null;
          purchasedVenue = snapRow.venue_name?.trim() || purchasedVenue;
        }
      }
      const nightPlan = {
        kind: item.kind,
        catalogSlug: item.catalogSlug ?? null,
        drinkOption: item.drinkOption ?? null,
        offerId: item.offerId ?? null,
        platformTakeCents: platformTakeCents(item.kind, item.unitPriceCents),
        timezone: "America/New_York",
        localDate: miami.date,
        localTime: miami.timeText,
        purchased: {
          included: purchasedIncluded,
          instructions: purchasedInstructions,
          address: purchasedAddress,
          amountCents: item.unitPriceCents,
          currency: normalizeStripeCurrency(item.currency ?? "usd"),
          guestCount: item.guestCount,
          experienceName: item.label,
          venueName: purchasedVenue,
        },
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
           $4, $5, $6, $7::timestamptz, $8, $9::spend_band, $10,
           ARRAY['hosted_experience']::text[], $3, $11::jsonb, 'draft', $12, $13, $14,
           $15, $3,
           now(), now(), now()
         )
         RETURNING id`,
        [
          user.id,
          storedEventId,
          item.kind,
          occasion,
          atmosphere,
          area,
          startsAt,
          item.guestCount,
          spendBandFor(item.unitPriceCents),
          item.kind === "vip_table" ? VIP_TERMS : EXPERIENCE_TERMS,
          JSON.stringify(nightPlan),
          item.offerId ?? null,
          orderId,
          item.catalogId,
          item.drinkOption ?? null,
        ],
      );
      const requestId = request.rows[0].id;

      const quote = await client.query<{ id: string }>(
        `INSERT INTO quotes (
           request_id, wingman_id, offer_id, subtotal_cents, service_fee_cents,
           taxes_cents, customer_fee_cents, total_cents, terms, status
         ) VALUES (
           $1, NULL, $2, $3, 0, 0, 0, $3, $4, 'accepted'
         )
         RETURNING id`,
        [
          requestId,
          item.offerId ?? null,
          item.unitPriceCents,
          item.kind === "vip_table" ? VIP_TERMS : EXPERIENCE_TERMS,
        ],
      );

      await client.query(
        `INSERT INTO order_items (
           order_id, request_id, kind, catalog_id, event_id, offer_id, drink_option,
           guest_count, unit_price_cents, venue_name, experience_name, starts_at, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, 'pending_payment')`,
        [
          orderId,
          requestId,
          item.kind,
          item.catalogId,
          storedEventId,
          item.offerId ?? null,
          item.drinkOption ?? null,
          item.guestCount,
          item.unitPriceCents,
          item.venueName ?? null,
          item.label,
          startsAt,
        ],
      );

      created.push({ requestId, quoteId: quote.rows[0].id, item });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005";
    const firstRequest = created[0];
    const currencies = new Set(
      created.map((row) => normalizeStripeCurrency(row.item.currency ?? "usd")),
    );
    if (currencies.size > 1) {
      throw new Error("All cart items must use the same currency.");
    }
    const currency = [...currencies][0] ?? "usd";
    const checkout = await stripe.checkout.sessions.create({
      mode: "payment",
      success_url: `${appUrl}/orders/${orderId}?paid=1`,
      cancel_url: `${appUrl}/cart?cancelled=1`,
      client_reference_id: orderId,
      metadata: {
        orderId,
        userId: user.id,
        requestId: firstRequest.requestId,
        requestIds: created.map((row) => row.requestId).join(","),
        cartFingerprint: fingerprint.slice(0, 450),
      },
      customer_email: user.email,
      customer_creation: "always",
      line_items: created.map((row) => ({
        quantity: 1,
        price_data: {
          currency,
          unit_amount: row.item.unitPriceCents,
          product_data: {
            name: row.item.label,
            description: row.item.kind === "vip_table" ? VIP_TERMS.slice(0, 400) : EXPERIENCE_TERMS.slice(0, 400),
          },
        },
      })),
    });

    await client.query(
      `UPDATE orders SET stripe_checkout_session_id = $2, updated_at = now() WHERE id = $1`,
      [orderId, checkout.id],
    );
    await client.query(
      `INSERT INTO payments (quote_id, request_id, order_id, stripe_checkout_session_id, amount_cents, status)
       VALUES ($1, $2, $3, $4, $5, 'checkout_created')
       ON CONFLICT (stripe_checkout_session_id) DO NOTHING`,
      [firstRequest.quoteId, firstRequest.requestId, orderId, checkout.id, totalCents],
    );
    await client.query(
      `UPDATE booking_requests
       SET status = 'payment_pending', updated_at = now()
       WHERE order_id = $1 AND status = 'draft'`,
      [orderId],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: "order",
      entityId: orderId,
      action: "checkout_created",
      toState: "payment_pending",
      payload: { totalCents, itemCount: created.length, serverPriced: true },
    });

    return {
      orderId,
      url: checkout.url,
      id: checkout.id,
      totalCents,
      requestIds: created.map((row) => row.requestId),
    };
  });
}
