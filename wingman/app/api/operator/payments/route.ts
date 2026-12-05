import { isResponse, requireOperator } from "@/lib/api/http";
import { bookingSearchPattern } from "@/lib/bookings/admin";
import { withUserContext } from "@/lib/db";
import { readStripeEnv, livePaymentsFlagEnabled } from "@/lib/payments/env";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = 12;

function httpPhoto(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!/^https?:\/\//i.test(text)) return null;
  return text;
}

function referenceFor(pass: unknown, requestId: string): string {
  const code = String(pass ?? "").trim();
  if (code) return code;
  return `WM-${requestId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

function moneyStatus(status: string, refundedCents: number): "paid" | "pending" | "failed" | "refunded" {
  if (status === "refunded" || status === "partially_refunded" || refundedCents > 0) return "refunded";
  if (status === "paid") return "paid";
  if (status === "failed" || status === "payment_failed") return "failed";
  return "pending";
}

export async function GET(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const url = new URL(request.url);
  const status = ["all", "paid", "pending", "failed", "refunded", "test"].includes(url.searchParams.get("status") ?? "")
    ? (url.searchParams.get("status") as string)
    : "all";
  const range = ["all", "today", "week", "month", "custom"].includes(url.searchParams.get("range") ?? "")
    ? (url.searchParams.get("range") as string)
    : "all";
  const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("from") ?? "") ? String(url.searchParams.get("from")) : "";
  const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("to") ?? "") ? String(url.searchParams.get("to")) : "";
  const pattern = bookingSearchPattern(url.searchParams.get("q"));
  const offset = Math.max(0, Math.min(Number(url.searchParams.get("offset") ?? 0) || 0, 5000));
  const stripe = readStripeEnv();
  const stripeMode = stripe.ok ? stripe.value.mode : "unconfigured";

  const payload = await withUserContext(user, async (client) => {
    const fee = await client.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'stripe_fee_cents'`,
    );
    const rows = await client.query(
      `SELECT p.id, p.request_id, p.amount_cents, p.refunded_cents, p.currency, p.status, p.created_at,
              p.stripe_payment_intent_id, p.stripe_checkout_session_id, p.receipt_url, p.card_brand, p.card_last4,
              COALESCE(p.is_test_fixture, false) AS is_test_fixture,
              r.status AS booking_status, r.starts_at, r.group_size, r.customer_id,
              COALESCE(e.name, r.occasion, 'Booking') AS event_name,
              COALESCE(v.name, '') AS venue_name,
              CASE
                WHEN e.image_url ~* '^https?://' THEN e.image_url
                WHEN v.hero_photo_url ~* '^https?://' THEN v.hero_photo_url
                ELSE ''
              END AS listing_photo,
              pr.display_name AS customer_name,
              pr.photo_url AS customer_photo,
              pr.updated_at AS customer_updated_at,
              b.night_pass_code
       FROM payments p
       JOIN booking_requests r ON r.id = p.request_id
       LEFT JOIN events e ON e.id = r.event_id
       LEFT JOIN venues v ON v.id = e.venue_id
       LEFT JOIN profiles pr ON pr.id = r.customer_id
       LEFT JOIN bookings b ON b.request_id = r.id
       WHERE (
         ($1 = 'test' AND COALESCE(r.is_test_fixture, false) = true)
         OR ($1 <> 'test' AND COALESCE(r.is_test_fixture, false) = false)
       )
       AND (
         $1 = 'all' OR $1 = 'test'
         OR ($1 = 'paid' AND p.status = 'paid' AND COALESCE(p.refunded_cents, 0) = 0)
         OR ($1 = 'refunded' AND (p.status IN ('refunded', 'partially_refunded') OR COALESCE(p.refunded_cents, 0) > 0))
         OR ($1 = 'failed' AND p.status IN ('failed', 'payment_failed'))
         OR ($1 = 'pending' AND p.status NOT IN ('paid', 'refunded', 'partially_refunded', 'failed', 'payment_failed') AND COALESCE(p.refunded_cents, 0) = 0)
       )
       AND (
         $2 = 'all'
         OR ($2 = 'today' AND (p.created_at AT TIME ZONE 'America/New_York')::date = (timezone('America/New_York', now()))::date)
         OR ($2 = 'week' AND (p.created_at AT TIME ZONE 'America/New_York')::date >= date_trunc('week', timezone('America/New_York', now()))::date)
         OR ($2 = 'month' AND (p.created_at AT TIME ZONE 'America/New_York')::date >= date_trunc('month', timezone('America/New_York', now()))::date)
         OR ($2 = 'custom' AND $3 <> '' AND $4 <> '' AND (p.created_at AT TIME ZONE 'America/New_York')::date BETWEEN $3::date AND $4::date)
       )
       AND (
         $5 = ''
         OR COALESCE(pr.display_name, '') ILIKE $5
         OR COALESCE(e.name, '') ILIKE $5
         OR COALESCE(v.name, '') ILIKE $5
         OR r.id::text ILIKE $5
         OR COALESCE(b.night_pass_code, '') ILIKE $5
         OR COALESCE(p.stripe_payment_intent_id, '') ILIKE $5
         OR COALESCE(p.stripe_checkout_session_id, '') ILIKE $5
         OR p.id::text ILIKE $5
       )
       ORDER BY p.created_at DESC
       LIMIT $6 OFFSET $7`,
      [status, range, from, to, pattern, PAGE + 1, offset],
    );
    const summary = await client.query(
      `WITH canon AS (
         SELECT DISTINCT ON (p.request_id)
           p.amount_cents, p.refunded_cents, p.currency, p.status
         FROM payments p
         JOIN booking_requests r ON r.id = p.request_id
         WHERE COALESCE(p.is_test_fixture, false) = false
           AND COALESCE(r.is_test_fixture, false) = false
           AND p.status IN ('paid', 'partially_refunded', 'refunded')
           AND (
             $1 = 'all'
             OR ($1 = 'today' AND (p.created_at AT TIME ZONE 'America/New_York')::date = (timezone('America/New_York', now()))::date)
             OR ($1 = 'week' AND (p.created_at AT TIME ZONE 'America/New_York')::date >= date_trunc('week', timezone('America/New_York', now()))::date)
             OR ($1 = 'month' AND (p.created_at AT TIME ZONE 'America/New_York')::date >= date_trunc('month', timezone('America/New_York', now()))::date)
             OR ($1 = 'custom' AND $2 <> '' AND $3 <> '' AND (p.created_at AT TIME ZONE 'America/New_York')::date BETWEEN $2::date AND $3::date)
           )
         ORDER BY p.request_id, p.created_at DESC
       )
       SELECT lower(currency) AS currency,
              COALESCE(SUM(amount_cents), 0)::int AS collected_cents,
              COALESCE(SUM(LEAST(refunded_cents, amount_cents)), 0)::int AS refunded_cents,
              COUNT(*)::int AS paid_bookings
       FROM canon
       GROUP BY 1
       ORDER BY 1`,
      [range, from, to],
    );
    return { rows: rows.rows, summary: summary.rows, feesStored: fee.rows.length > 0 };
  });

  const hasMore = payload.rows.length > PAGE;
  const payments = payload.rows.slice(0, PAGE).map((row) => {
    const record = row as Record<string, unknown>;
    const customerId = record.customer_id ? String(record.customer_id) : "";
    const refunded = Number(record.refunded_cents ?? 0);
    const statusText = String(record.status ?? "");
    return {
      id: String(record.id),
      requestId: String(record.request_id),
      reference: referenceFor(record.night_pass_code, String(record.request_id)),
      amountCents: Number(record.amount_cents ?? 0),
      refundedCents: refunded,
      currency: String(record.currency || "usd").toLowerCase(),
      status: statusText,
      bucket: moneyStatus(statusText, refunded),
      bookingStatus: String(record.booking_status ?? ""),
      paidAt: record.created_at ? new Date(String(record.created_at)).toISOString() : null,
      startsAt: record.starts_at ? new Date(String(record.starts_at)).toISOString() : null,
      guestCount: record.group_size == null ? null : Number(record.group_size),
      eventName: String(record.event_name || "Booking"),
      venueName: String(record.venue_name || ""),
      listingPhoto: httpPhoto(record.listing_photo),
      customerName: String(record.customer_name || "Customer"),
      customerId,
      customerPhoto: customerId
        ? staffProfilePhotoUrl(customerId, profilePhotoVersion({ photoUrl: record.customer_photo ? String(record.customer_photo) : null, updatedAt: record.customer_updated_at ? String(record.customer_updated_at) : null }))
        : null,
      testFixture: record.is_test_fixture === true,
      hasReceipt: Boolean(record.receipt_url),
    };
  });

  return NextResponse.json({
    payments,
    offset,
    hasMore,
    summary: (payload.summary as Array<Record<string, unknown>>).map((row) => ({
      currency: String(row.currency || "usd"),
      collectedCents: Number(row.collected_cents ?? 0),
      refundedCents: Number(row.refunded_cents ?? 0),
      netCents: Number(row.collected_cents ?? 0) - Number(row.refunded_cents ?? 0),
      paidBookings: Number(row.paid_bookings ?? 0),
    })),
    feeNote: payload.feesStored
      ? "Processing fees are stored separately and are excluded from these totals."
      : "Processing fees are not stored and are excluded.",
    stripeMode,
    livePayments: livePaymentsFlagEnabled(),
  });
}
