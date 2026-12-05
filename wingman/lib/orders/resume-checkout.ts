import type { AuthUser } from "@/lib/auth/types";
import { fixedPartySize } from "@/lib/catalog/party-size";
import {
  experienceLineCharge,
  isAgreedSlug,
  isPriceType,
  type PriceType,
} from "@/lib/catalog/pricing";
import { withUserContext } from "@/lib/db";
import { writeAudit } from "@/lib/marketplace/audit";
import { assertCheckoutAllowed } from "@/lib/payments/checkout-guard";
import { readStripeEnv } from "@/lib/payments/env";
import type { RequestStatus } from "@/lib/marketplace/constants";
import { isRequestStatus, paymentUnlocked } from "@/lib/marketplace/request-machine";
import { getStripeClient } from "@/services/stripe";

export { bookingNeedsPayment } from "@/lib/orders/payment-state";

type Line = {
  requestId: string;
  quoteId: string;
  label: string;
  amountCents: number;
  catalogSlug: string | null;
  guestCount: number;
};

/** Server Pay Now amount. Dinner, nightclub, and yacht stay one booking total. */
export function serverLineAmount(args: {
  catalogSlug: string | null;
  catalogPriceCents: number | null;
  catalogPriceType?: PriceType | null;
  guestCount: number;
  quoteCents: number;
}): number {
  if (
    isAgreedSlug(args.catalogSlug) &&
    typeof args.catalogPriceCents === "number" &&
    args.catalogPriceCents >= 1 &&
    Number.isInteger(args.guestCount) &&
    args.guestCount >= 1 &&
    args.guestCount <= 2
  ) {
    return experienceLineCharge(
      {
        slug: args.catalogSlug,
        priceCents: args.catalogPriceCents,
        priceType: isPriceType(args.catalogPriceType) ? args.catalogPriceType : undefined,
      },
      args.guestCount,
    ).lineCents;
  }
  if (!Number.isInteger(args.quoteCents) || args.quoteCents < 1) {
    throw new Error("Checkout is hidden until an admin sets a real price for this experience.");
  }
  return args.quoteCents;
}

/**
 * Resume or create Stripe Checkout for an unpaid booking request.
 * Reuses an open session when the cart fingerprint still matches.
 * Never marks the booking paid — webhook only.
 */
export async function resumeBookingCheckout(user: AuthUser, requestId: string) {
  const env = readStripeEnv();
  if (!env.ok) {
    throw new Error("Payment is not available right now.");
  }

  return withUserContext(user, async (client) => {
    const request = await client.query<{
      id: string;
      status: string;
      customer_id: string;
      order_id: string | null;
      group_size: number;
      is_test_fixture: boolean;
      occasion: string | null;
      catalog_slug: string | null;
      catalog_price_cents: number | null;
      catalog_price_type: string | null;
    }>(
      `SELECT r.id, r.status, r.customer_id, r.order_id, r.group_size, COALESCE(r.is_test_fixture, false) AS is_test_fixture,
              r.occasion, c.slug AS catalog_slug, c.price_cents AS catalog_price_cents,
              c.price_type AS catalog_price_type
       FROM booking_requests r
       LEFT JOIN experience_catalog c ON c.id = r.catalog_id
       WHERE r.id = $1`,
      [requestId],
    );
    const row = request.rows[0];
    if (!row || !isRequestStatus(row.status)) throw new Error("Booking not found.");
    if (row.customer_id !== user.id && user.role !== "admin" && user.role !== "owner") {
      throw new Error("Only the customer can start checkout.");
    }
    if (!paymentUnlocked(row.status as RequestStatus)) {
      throw new Error("Payment is unavailable for this booking right now.");
    }

    const paid = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payments
       WHERE (request_id = $1 OR ($2::uuid IS NOT NULL AND order_id = $2))
         AND status IN ('paid', 'refunded')`,
      [requestId, row.order_id],
    );
    assertCheckoutAllowed({
      status: row.status as RequestStatus,
      existingPaid: (paid.rows[0]?.n ?? 0) > 0,
    });

    // Prefer paying the whole unpaid order when this request belongs to one.
    const siblingIds = row.order_id
      ? (
          await client.query<{ id: string }>(
            `SELECT id FROM booking_requests
             WHERE order_id = $1
               AND status IN ('draft', 'accepted', 'payment_pending')
             ORDER BY created_at ASC`,
            [row.order_id],
          )
        ).rows.map((item) => item.id)
      : [requestId];
    const targetIds = siblingIds.length > 0 ? siblingIds : [requestId];

    const lines: Line[] = [];
    for (const id of targetIds) {
      const detail = await client.query<{
        id: string;
        group_size: number;
        occasion: string | null;
        catalog_slug: string | null;
        catalog_price_cents: number | null;
        catalog_price_type: string | null;
        quote_id: string | null;
        quote_cents: number | null;
        item_label: string | null;
      }>(
        `SELECT r.id, r.group_size, r.occasion,
                c.slug AS catalog_slug, c.price_cents AS catalog_price_cents,
                c.price_type AS catalog_price_type,
                q.id AS quote_id, q.total_cents AS quote_cents,
                oi.experience_name AS item_label
         FROM booking_requests r
         LEFT JOIN experience_catalog c ON c.id = r.catalog_id
         LEFT JOIN LATERAL (
           SELECT id, total_cents FROM quotes
           WHERE request_id = r.id AND status = 'accepted'
           ORDER BY created_at DESC LIMIT 1
         ) q ON true
         LEFT JOIN LATERAL (
           SELECT experience_name FROM order_items
           WHERE request_id = r.id
           ORDER BY created_at DESC LIMIT 1
         ) oi ON true
         WHERE r.id = $1`,
        [id],
      );
      const item = detail.rows[0];
      if (!item?.quote_id || item.quote_cents == null) {
        throw new Error("Checkout is hidden until an admin sets a real price for this experience.");
      }
      const required = fixedPartySize(item.catalog_slug);
      const storedGuests = Math.min(2, Math.max(1, Number(item.group_size) || 1));
      const guests = required ?? storedGuests;
      if (required != null && Number(item.group_size) !== required) {
        await client.query(
          `UPDATE booking_requests
           SET group_size = $2, updated_at = now()
           WHERE id = $1
             AND status IN ('draft', 'accepted', 'payment_pending')`,
          [id, required],
        );
        await client.query(`UPDATE order_items SET guest_count = $2 WHERE request_id = $1`, [id, required]);
      }
      const amountCents = serverLineAmount({
        catalogSlug: item.catalog_slug,
        catalogPriceCents: item.catalog_price_cents == null ? null : Number(item.catalog_price_cents),
        catalogPriceType: isPriceType(item.catalog_price_type) ? item.catalog_price_type : null,
        guestCount: guests,
        quoteCents: Number(item.quote_cents),
      });
      // Keep quote row aligned with server math so webhook amount matches.
      if (Number(item.quote_cents) !== amountCents) {
        await client.query(`UPDATE quotes SET total_cents = $2, subtotal_cents = $2 WHERE id = $1`, [
          item.quote_id,
          amountCents,
        ]);
      }
      lines.push({
        requestId: id,
        quoteId: item.quote_id,
        label: String(item.item_label || item.occasion || "Wingman Experience"),
        amountCents,
        catalogSlug: item.catalog_slug,
        guestCount: guests,
      });
    }

    const totalCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
    if (totalCents < 1) {
      throw new Error("Checkout is hidden until an admin sets a real price for this experience.");
    }
    const fingerprint = lines
      .map((line) => `${line.requestId}:${line.amountCents}:${line.guestCount}`)
      .sort()
      .join("|");

    const stripe = getStripeClient();
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://wingman-app.com";

    // Reuse an open Stripe session for the same lines when possible.
    const existing = await client.query<{ id: string; stripe_checkout_session_id: string | null }>(
      `SELECT id, stripe_checkout_session_id FROM payments
       WHERE status = 'checkout_created'
         AND stripe_checkout_session_id IS NOT NULL
         AND (
           request_id = ANY($1::uuid[])
           OR ($2::uuid IS NOT NULL AND order_id = $2)
         )
       ORDER BY created_at DESC
       LIMIT 8`,
      [lines.map((line) => line.requestId), row.order_id],
    );
    for (const payment of existing.rows) {
      if (!payment.stripe_checkout_session_id) continue;
      try {
        const session = await stripe.checkout.sessions.retrieve(payment.stripe_checkout_session_id);
        if (
          session.status === "open" &&
          session.url &&
          session.metadata?.cartFingerprint === fingerprint.slice(0, 450) &&
          Number(session.amount_total ?? 0) === totalCents
        ) {
          return {
            url: session.url,
            id: session.id,
            totalCents,
            reused: true,
            orderId: row.order_id,
            requestIds: lines.map((line) => line.requestId),
          };
        }
      } catch {
        // Create a fresh session below.
      }
    }

    const primary = lines[0];
    const successPath = row.is_test_fixture
      ? `/test/booking/${requestId}?paid=1`
      : `/booking/${requestId}?paid=1`;
    const cancelPath = row.is_test_fixture
      ? `/test/booking/${requestId}?cancelled=1`
      : `/booking/${requestId}?cancelled=1`;

    const checkout = await stripe.checkout.sessions.create({
      mode: "payment",
      success_url: `${appUrl}${successPath}`,
      cancel_url: `${appUrl}${cancelPath}`,
      client_reference_id: row.order_id ?? requestId,
      metadata: {
        requestId: primary.requestId,
        requestIds: lines.map((line) => line.requestId).join(","),
        quoteId: primary.quoteId,
        userId: user.id,
        orderId: row.order_id ?? "",
        cartFingerprint: fingerprint.slice(0, 450),
      },
      customer_email: user.email,
      customer_creation: "always",
      line_items: lines.map((line) => ({
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: line.amountCents,
          product_data: {
            name: line.label.slice(0, 120),
            description: "Wingman Experience. Payment is not a venue-confirmed reservation. Fulfillment is pending after pay.",
          },
        },
      })),
    });

    if (row.order_id) {
      await client.query(
        `UPDATE orders
         SET status = 'pending_payment',
             total_cents = $2,
             stripe_checkout_session_id = $3,
             updated_at = now()
         WHERE id = $1`,
        [row.order_id, totalCents, checkout.id],
      );
      for (const line of lines) {
        await client.query(
          `UPDATE order_items
           SET unit_price_cents = $3, status = 'pending_payment'
           WHERE order_id = $1 AND request_id = $2`,
          [row.order_id, line.requestId, line.amountCents],
        );
      }
    }

    await client.query(
      `INSERT INTO payments (quote_id, request_id, order_id, stripe_checkout_session_id, amount_cents, status, is_test_fixture)
       VALUES ($1, $2, $3, $4, $5, 'checkout_created', $6)
       ON CONFLICT (stripe_checkout_session_id) DO NOTHING`,
      [primary.quoteId, primary.requestId, row.order_id, checkout.id, totalCents, row.is_test_fixture],
    );
    await client.query(
      `UPDATE booking_requests
       SET status = 'payment_pending', updated_at = now()
       WHERE id = ANY($1::uuid[]) AND status IN ('accepted', 'draft', 'payment_pending')`,
      [lines.map((line) => line.requestId)],
    );
    await writeAudit(client, {
      actorId: user.id,
      entityType: row.order_id ? "order" : "payment",
      entityId: row.order_id ?? checkout.id,
      action: "checkout_resumed",
      toState: "payment_pending",
      payload: { totalCents, itemCount: lines.length, serverPriced: true, reused: false },
    });

    return {
      url: checkout.url,
      id: checkout.id,
      totalCents,
      reused: false,
      orderId: row.order_id,
      requestIds: lines.map((line) => line.requestId),
      amountTotal: totalCents,
      lineItems: lines.map((line) => ({
        requestId: line.requestId,
        amountCents: line.amountCents,
        guestCount: line.guestCount,
        catalogSlug: line.catalogSlug,
      })),
    };
  });
}
