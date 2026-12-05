import { NextResponse } from "next/server";
import { loadStripeReceiptHint, persistReceiptHint } from "@/lib/account/stripe-receipt";
import { getPool } from "@/lib/db";
import { notifyBookingConfirmed, notifyPaymentConfirmed, notifyRefund } from "@/lib/email/booking-mail";
import { confirmPaidRequest } from "@/lib/marketplace/service";
import { confirmPaidOrder, markOrderFailed, markOrderRefunded } from "@/lib/orders/confirm";
import { readStripeEnv } from "@/lib/payments/env";
import { refundKindFromCharge } from "@/lib/payments/refund";
import { applyStripeWebhookEvent } from "@/lib/payments/webhook";
import { deliverBookingNotices } from "@/lib/sms/deliver";
import { getStripeClient } from "@/services/stripe";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const env = readStripeEnv();
  if (!env.ok) {
    return NextResponse.json({ error: env.error }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature." }, { status: 400 });
  }

  const raw = await request.text();
  let event: { id: string; type: string; data: { object: Record<string, unknown> } };
  try {
    const stripe = getStripeClient();
    event = stripe.webhooks.constructEvent(raw, signature, env.value.webhookSecret) as unknown as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  const client = await getPool().connect();
  let paidMail: { orderId: string | null; requestIds: string[] } | null = null;
  const refundMail: Array<{ requestId: string; amountCents: number; full: boolean; stripeRefundId?: string }> = [];
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config($1, $2, true)", ["app.role", "owner"]);
    const seen = await client.query("SELECT event_id FROM stripe_webhook_events WHERE event_id = $1", [
      event.id,
    ]);
    const result = applyStripeWebhookEvent({
      eventId: event.id,
      type: event.type,
      alreadyProcessed: seen.rows.length > 0,
      checkoutSessionId: typeof event.data.object.id === "string" ? event.data.object.id : null,
      paymentIntentId:
        typeof event.data.object.payment_intent === "string"
          ? event.data.object.payment_intent
          : null,
      refundedCents:
        typeof event.data.object.amount_refunded === "number" ? event.data.object.amount_refunded : 0,
      paymentStatus:
        typeof event.data.object.payment_status === "string"
          ? event.data.object.payment_status
          : null,
    });

    if (result.duplicate) {
      await client.query("COMMIT");
      return NextResponse.json({ ok: true, duplicate: true });
    }

    await client.query(
      "INSERT INTO stripe_webhook_events (event_id, event_type) VALUES ($1, $2) ON CONFLICT (event_id) DO NOTHING",
      [event.id, event.type],
    );

    const metadata = (event.data.object.metadata ?? {}) as Record<string, string>;
    const requestId = metadata.requestId;
    const orderId = metadata.orderId;
    const sessionId = typeof event.data.object.id === "string" ? event.data.object.id : null;

    if (result.applied && result.nextStatus === "paid" && (orderId || requestId)) {
      const requestIds: string[] = [];
      if (orderId) {
        await confirmPaidOrder(client, orderId, result.paymentIntentId ?? null);
        const items = await client.query<{ request_id: string }>(
          `SELECT request_id FROM order_items WHERE order_id = $1 AND request_id IS NOT NULL`,
          [orderId],
        );
        for (const item of items.rows) requestIds.push(item.request_id);
      } else if (requestId) {
        await confirmPaidRequest(client, requestId, result.paymentIntentId ?? null);
        requestIds.push(requestId);
      }
      if (sessionId) {
        await client.query(
          `UPDATE payments
           SET status = 'paid', stripe_payment_intent_id = $2, updated_at = now()
           WHERE stripe_checkout_session_id = $1`,
          [sessionId, result.paymentIntentId ?? null],
        );
      }
      const customerFromEvent =
        typeof event.data.object.customer === "string" ? event.data.object.customer : null;
      const hint = sessionId
        ? await loadStripeReceiptHint(sessionId)
        : { last4: null, brand: null, receiptUrl: null, customerId: customerFromEvent };
      await persistReceiptHint(client, {
        checkoutSessionId: sessionId,
        paymentIntentId: result.paymentIntentId ?? null,
        hint: { ...hint, customerId: hint.customerId ?? customerFromEvent },
        userId: metadata.userId ?? null,
      });
      paidMail = { orderId: orderId ?? null, requestIds };
    }

    // Refunds: only `charge.refunded` is authoritative (refund.created can still be pending).
    // Charge objects carry no checkout metadata, so resolve the booking from the stored payment intent.
    if (result.applied && result.nextStatus === "refunded" && event.type === "charge.refunded") {
      const pi = typeof event.data.object.payment_intent === "string" ? event.data.object.payment_intent : null;
      const chargeAmount = typeof event.data.object.amount === "number" ? event.data.object.amount : null;
      const kind = refundKindFromCharge({
        amountRefundedCents: result.refundedCents ?? 0,
        chargeAmountCents: chargeAmount,
      });
      if (pi && kind !== "none") {
        const owners = await client.query<{ request_id: string; order_id: string | null }>(
          `SELECT p.request_id, p.order_id FROM payments p WHERE p.stripe_payment_intent_id = $1`,
          [pi],
        );
        const refundedCents = result.refundedCents ?? 0;
        for (const owner of owners.rows) {
          await client.query(
            `UPDATE payments SET refunded_cents = GREATEST(refunded_cents, $2),
                    status = $3, updated_at = now()
             WHERE request_id = $1 AND stripe_payment_intent_id = $4`,
            [owner.request_id, refundedCents, kind === "full" ? "refunded" : "partially_refunded", pi],
          );
          if (kind === "full") {
            await client.query(
              `UPDATE booking_requests SET status = 'refunded', updated_at = now()
               WHERE id = $1 AND status NOT IN ('refunded')`,
              [owner.request_id],
            );
          }
        }
        const orderIds = [...new Set(owners.rows.map((o) => o.order_id).filter((v): v is string => Boolean(v)))];
        if (kind === "full") {
          for (const id of orderIds) await markOrderRefunded(client, id, refundedCents);
        }
        await client.query(
          `INSERT INTO audit_events (actor_id, entity_type, entity_id, action, from_state, to_state, payload)
           VALUES (NULL, 'payment', $1, $2, 'paid', $3, $4::jsonb)`,
          [
            pi,
            kind === "full" ? "refund_completed" : "refund_partial",
            kind === "full" ? "refunded" : "partially_refunded",
            JSON.stringify({ refundedCents, chargeAmount }),
          ],
        );
        const refunds = event.data.object.refunds as { data?: Array<{ id?: string; status?: string }> } | undefined;
        const stripeRefundId =
          refunds?.data?.find((item) => item.status === "succeeded" && item.id)?.id ?? refunds?.data?.find((item) => item.id)?.id;
        for (const owner of owners.rows) {
          refundMail.push({
            requestId: owner.request_id,
            amountCents: refundedCents,
            full: kind === "full",
            stripeRefundId,
          });
        }
      }
    }

    if (!result.applied && result.nextStatus === "payment_failed" && (orderId || requestId)) {
      if (orderId) {
        await markOrderFailed(client, orderId);
      } else if (requestId) {
        await client.query(
          `UPDATE payments SET status = 'failed', updated_at = now()
           WHERE request_id = $1 AND status = 'checkout_created'`,
          [requestId],
        );
      }
      await client.query(
        `INSERT INTO audit_events (actor_id, entity_type, entity_id, action, from_state, to_state, payload)
         VALUES (NULL, 'payment', $1, 'payment_failed', 'payment_pending', 'payment_failed', '{}'::jsonb)`,
        [orderId ?? requestId],
      );
    }

    if (result.applied && result.nextStatus === "disputed" && requestId) {
      await client.query(
        `UPDATE booking_requests SET status = 'disputed', updated_at = now() WHERE id = $1`,
        [requestId],
      );
      await client.query(
        `UPDATE payments SET dispute_status = $2, updated_at = now() WHERE request_id = $1`,
        [requestId, result.disputeStatus],
      );
    }

    await client.query("COMMIT");

    // Mail only after confirmed paid commit. Dedupe keys keep webhook retries idempotent.
    if (paidMail) {
      try {
        await notifyPaymentConfirmed(paidMail.orderId, paidMail.requestIds[0] ?? null);
      } catch (error) {
        console.error(`[payment-email] failed: ${error instanceof Error ? error.message : "unknown"}`);
      }
      for (const id of paidMail.requestIds) {
        try {
          await notifyBookingConfirmed(id);
        } catch (error) {
          console.error(`[booking-email] ${id} failed: ${error instanceof Error ? error.message : "unknown"}`);
        }
        try {
          await deliverBookingNotices(id);
        } catch (error) {
          console.error(`[booking-sms] ${id} failed: ${error instanceof Error ? error.message : "unknown"}`);
        }
      }
    }

    for (const notice of refundMail) {
      try {
        await notifyRefund(notice.requestId, notice);
      } catch (error) {
        console.error(`[refund-email] ${notice.requestId} failed: ${error instanceof Error ? error.message : "unknown"}`);
      }
    }

    return NextResponse.json({ ok: true, applied: result.applied, status: result.nextStatus });
  } catch (error) {
    await client.query("ROLLBACK");
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Webhook failed." },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}
