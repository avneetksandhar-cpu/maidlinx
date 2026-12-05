import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { withUserContext } from "@/lib/db";
import { writeAudit } from "@/lib/marketplace/audit";
import { livePaymentsFlagEnabled, readStripeEnv } from "@/lib/payments/env";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";
import { getStripeClient } from "@/services/stripe";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

function httpPhoto(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return /^https?:\/\//i.test(text) ? text : null;
}

function referenceFor(pass: unknown, requestId: string): string {
  const code = String(pass ?? "").trim();
  if (code) return code;
  return `WM-${requestId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

async function loadPayment(user: Parameters<typeof withUserContext>[0], id: string) {
  return withUserContext(user, async (client) => {
    const payment = await client.query(
      `SELECT p.id, p.request_id, p.amount_cents, p.refunded_cents, p.currency, p.status, p.created_at, p.updated_at,
              p.stripe_payment_intent_id, p.stripe_checkout_session_id, p.receipt_url, p.card_brand, p.card_last4,
              p.dispute_status, COALESCE(p.is_test_fixture, false) AS is_test_fixture,
              r.status AS booking_status, r.starts_at, r.group_size, r.customer_id,
              COALESCE(e.name, r.occasion, 'Booking') AS event_name,
              COALESCE(v.name, '') AS venue_name,
              CASE
                WHEN e.image_url ~* '^https?://' THEN e.image_url
                WHEN v.hero_photo_url ~* '^https?://' THEN v.hero_photo_url
                ELSE ''
              END AS listing_photo,
              pr.display_name AS customer_name, pr.photo_url AS customer_photo, pr.updated_at AS customer_updated_at,
              b.night_pass_code,
              COALESCE((SELECT SUM(amount_cents) FROM stripe_refunds sr WHERE sr.request_id = p.request_id), 0)::int AS refunded_sum
       FROM payments p
       JOIN booking_requests r ON r.id = p.request_id
       LEFT JOIN events e ON e.id = r.event_id
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN profiles pr ON pr.id = r.customer_id
       LEFT JOIN bookings b ON b.request_id = r.id
       WHERE p.id = $1::uuid`,
      [id],
    );
    const row = payment.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    const requestId = String(row.request_id);
    const activity = await client.query(
      `SELECT kind, detail, amount_cents, created_at FROM (
         SELECT 'refund' AS kind, COALESCE(reason, 'Refund') AS detail, amount_cents, created_at
         FROM stripe_refunds WHERE request_id = $1::uuid
         UNION ALL
         SELECT action, COALESCE(reason, action), NULL::int, created_at
         FROM booking_admin_actions WHERE request_id = $1::uuid
       ) activity
       ORDER BY created_at DESC
       LIMIT 30`,
      [requestId],
    );
    return { row, activity: activity.rows as Array<Record<string, unknown>> };
  });
}

function present(row: Record<string, unknown>, activity: Array<Record<string, unknown>>, failureMessage: string | null) {
  const customerId = row.customer_id ? String(row.customer_id) : "";
  const amount = Number(row.amount_cents ?? 0);
  const refunded = Math.max(Number(row.refunded_cents ?? 0), Number(row.refunded_sum ?? 0));
  const status = String(row.status ?? "");
  const stripe = readStripeEnv();
  const mode = stripe.ok ? stripe.value.mode : "unconfigured";
  const remaining = Math.max(0, amount - refunded);
  const eligible =
    mode === "test" &&
    !livePaymentsFlagEnabled() &&
    Boolean(row.stripe_payment_intent_id) &&
    (status === "paid" || status === "partially_refunded") &&
    remaining >= 1;
  return {
    id: String(row.id),
    requestId: String(row.request_id),
    reference: referenceFor(row.night_pass_code, String(row.request_id)),
    amountCents: amount,
    refundedCents: refunded,
    remainingCents: remaining,
    currency: String(row.currency || "usd").toLowerCase(),
    status,
    bookingStatus: String(row.booking_status ?? ""),
    paidAt: row.created_at ? new Date(String(row.created_at)).toISOString() : null,
    startsAt: row.starts_at ? new Date(String(row.starts_at)).toISOString() : null,
    guestCount: row.group_size == null ? null : Number(row.group_size),
    eventName: String(row.event_name || "Booking"),
    venueName: String(row.venue_name || ""),
    listingPhoto: httpPhoto(row.listing_photo),
    customerName: String(row.customer_name || "Customer"),
    customerId,
    customerPhoto: customerId
      ? staffProfilePhotoUrl(
          customerId,
          profilePhotoVersion({
            photoUrl: row.customer_photo ? String(row.customer_photo) : null,
            updatedAt: row.customer_updated_at ? String(row.customer_updated_at) : null,
          }),
        )
      : null,
    receiptUrl: row.receipt_url ? String(row.receipt_url) : null,
    cardBrand: row.card_brand ? String(row.card_brand) : null,
    cardLast4: row.card_last4 ? String(row.card_last4) : null,
    processorReference: row.stripe_payment_intent_id ? String(row.stripe_payment_intent_id) : row.stripe_checkout_session_id ? String(row.stripe_checkout_session_id) : null,
    disputeStatus: row.dispute_status ? String(row.dispute_status) : null,
    testFixture: row.is_test_fixture === true,
    canRefund: eligible,
    refundBlockedReason: eligible
      ? null
      : mode !== "test" || livePaymentsFlagEnabled()
        ? "Live-mode refunds are blocked."
        : status !== "paid" && status !== "partially_refunded"
          ? "Only a paid payment can be refunded."
          : remaining < 1
            ? "Nothing is left to refund."
            : "There is no processor payment to refund.",
    failureMessage,
    stripeMode: mode,
    partialEffect: "A partial refund does not cancel the booking or release the seat.",
    fullEffect: "A confirmed full refund marks the booking refunded, so it no longer holds a seat. Cancelling without a refund is a separate action.",
    activity: activity.map((item) => ({
      kind: String(item.kind || ""),
      detail: String(item.detail || ""),
      amountCents: item.amount_cents == null ? null : Number(item.amount_cents),
      at: item.created_at ? new Date(String(item.created_at)).toISOString() : null,
    })),
  };
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  if (!UUID.test(id)) return jsonError("Payment not found.", 404);
  const loaded = await loadPayment(user, id);
  if (!loaded) return jsonError("Payment not found.", 404);
  let failure: string | null = null;
  const status = String(loaded.row.status ?? "");
  const intent = loaded.row.stripe_payment_intent_id ? String(loaded.row.stripe_payment_intent_id) : "";
  if ((status === "failed" || status === "payment_failed") && intent) {
    const env = readStripeEnv();
    if (env.ok && env.value.mode === "test") {
      try {
        const processor = await getStripeClient().paymentIntents.retrieve(intent);
        failure = processor.last_payment_error?.message ?? null;
      } catch {
        failure = null;
      }
    }
  }
  return NextResponse.json({ payment: present(loaded.row, loaded.activity, failure) });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  if (!UUID.test(id)) return jsonError("Payment not found.", 404);
  let body: { action?: string };
  try {
    body = (await request.json()) as { action?: string };
  } catch {
    return jsonError("Invalid request.", 400);
  }
  if (body.action !== "refresh") return jsonError("Unknown action.", 400);
  const loaded = await loadPayment(user, id);
  if (!loaded) return jsonError("Payment not found.", 404);
  const intentId = loaded.row.stripe_payment_intent_id ? String(loaded.row.stripe_payment_intent_id) : "";
  if (!intentId) return jsonError("This payment has no processor reference to refresh.", 409);
  const env = readStripeEnv();
  if (!env.ok || env.value.mode !== "test" || livePaymentsFlagEnabled()) {
    return jsonError("Status was not refreshed. Live-mode Stripe is not used here.", 403);
  }
  let processorStatus = "";
  let refunded = 0;
  try {
    const stripe = getStripeClient();
    const intent = await stripe.paymentIntents.retrieve(intentId);
    if (intent.livemode) return jsonError("This payment is in Stripe live mode. Local status was not changed.", 403);
    processorStatus = intent.status;
    const listed = await stripe.refunds.list({ payment_intent: intentId, limit: 20 });
    await withUserContext(user, async (client) => {
      for (const refund of listed.data) {
        if (refund.status !== "succeeded") continue;
        await client.query(
          `INSERT INTO stripe_refunds (request_id, stripe_refund_id, amount_cents, reason)
           VALUES ($1::uuid, $2, $3, $4)
           ON CONFLICT (stripe_refund_id) DO NOTHING`,
          [String(loaded.row.request_id), refund.id, refund.amount, refund.reason ?? "processor"],
        );
      }
      const sum = await client.query<{ refunded: number }>(
        `SELECT COALESCE(SUM(amount_cents), 0)::int AS refunded FROM stripe_refunds WHERE request_id = $1::uuid`,
        [String(loaded.row.request_id)],
      );
      refunded = Number(sum.rows[0]?.refunded ?? 0);
      const amount = Number(loaded.row.amount_cents ?? 0);
      const capped = Math.min(refunded, amount);
      if (capped > Number(loaded.row.refunded_cents ?? 0)) {
        const next = capped >= amount ? "refunded" : "partially_refunded";
        await client.query(
          `UPDATE payments SET refunded_cents = $2, status = $3, updated_at = now() WHERE id = $1::uuid`,
          [id, capped, next],
        );
        if (next === "refunded") {
          await client.query(
            `UPDATE booking_requests SET status = 'refunded', updated_at = now()
             WHERE id = $1::uuid AND status <> 'refunded'`,
            [String(loaded.row.request_id)],
          );
        }
      }
      await writeAudit(client, {
        actorId: user.id,
        entityType: "payment",
        entityId: id,
        action: "refresh_status",
        toState: processorStatus,
        payload: { refundedCents: cappedSafe(refunded, amount) },
      });
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Stripe could not refresh this payment.", 502);
  }
  const again = await loadPayment(user, id);
  if (!again) return jsonError("Payment not found.", 404);
  return NextResponse.json({
    ok: true,
    processorStatus,
    payment: present(again.row, again.activity, null),
  });
}

function cappedSafe(refunded: number, amount: number): number {
  return Math.min(Math.max(0, refunded), Math.max(0, amount));
}
