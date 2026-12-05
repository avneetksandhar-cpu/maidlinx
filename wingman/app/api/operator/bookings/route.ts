import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { recordProductEvent, serverEvent } from "@/lib/analytics/record";
import { cancelRetention } from "@/lib/analytics/retention";
import {
  AdminBookingError,
  createAdminBooking,
} from "@/lib/bookings/admin-service";
import { bookingSearchPattern, canCancelStatus, cancelRefundReminder, clampPage } from "@/lib/bookings/admin";
import { OWNER_OPERATED_WINGMAN_ID } from "@/lib/bookings/owner-exemption";
import { ageDeniedRefundCents, confirmBookingGate } from "@/lib/bookings/guard";
import { planRefund, refundIdempotencyKey, refundOutcome } from "@/lib/payments/refund";
import { assertRefundableTestPayment } from "@/lib/payments/refund-guard";
import { profilePhotoVersion, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";
import { getSql } from "@/lib/neon";
import { getStripeClient } from "@/services/stripe";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const url = new URL(request.url);
  const eligibleFor = url.searchParams.get("eligibleFor") ?? "";
  if (eligibleFor) {
    const { listAssignableWingmen } = await import("@/lib/orders/assign");
    const wingmen = await listAssignableWingmen(eligibleFor);
    return NextResponse.json({ wingmen });
  }
  const candidatesFor = url.searchParams.get("candidatesFor") ?? "";
  if (candidatesFor) {
    const { listWingmanCandidates } = await import("@/lib/orders/assign");
    const wingmen = await listWingmanCandidates(candidatesFor);
    return NextResponse.json({ wingmen });
  }
  if (url.searchParams.get("wingmen") === "1") {
    const wingmen = (await getSql()`
      SELECT w.id, w.display_name
      FROM wingmen w
      JOIN wingman_screening s ON s.wingman_id = w.id
      WHERE w.id = ${OWNER_OPERATED_WINGMAN_ID}::uuid
        AND w.verification_status = 'verified'
        AND s.bookable = true
        AND w.suspended_at IS NULL
        AND COALESCE(w.is_test_fixture, false) = false
      ORDER BY w.display_name
      LIMIT 200
    `) as Array<{ id: string; display_name: string }>;
    return NextResponse.json({ wingmen: wingmen.map((row) => ({ id: row.id, displayName: row.display_name })) });
  }
  const eventSearch = url.searchParams.get("eventSearch");
  if (eventSearch !== null) {
    const pattern = bookingSearchPattern(eventSearch) || "%";
    const events = (await getSql()`
      SELECT e.id, e.name, e.starts_at, e.experience_category, e.capacity, v.name AS venue_name,
             CASE
               WHEN e.image_url IS NOT NULL AND btrim(e.image_url) <> '' AND e.image_url !~* '^data:' THEN e.image_url
               WHEN v.hero_photo_url IS NOT NULL AND btrim(v.hero_photo_url) <> '' AND v.hero_photo_url !~* '^data:' THEN v.hero_photo_url
               ELSE ''
             END AS photo_url
      FROM events e
      JOIN venues v ON v.id = e.venue_id
      WHERE COALESCE(e.is_test_fixture, false) = false
        AND v.archived_at IS NULL
        AND e.starts_at > now() - interval '1 day'
        AND (e.name ILIKE ${pattern} OR v.name ILIKE ${pattern})
      ORDER BY e.starts_at ASC
      LIMIT 20
    `) as Array<Record<string, unknown>>;
    return NextResponse.json({ events });
  }
  const assignedRaw = url.searchParams.get("assigned") ?? "";
  const assigned = /^[0-9a-f-]{36}$/i.test(assignedRaw) ? assignedRaw : "";
  const status = (url.searchParams.get("status") ?? "").slice(0, 40);
  const pattern = bookingSearchPattern(url.searchParams.get("q"));
  const page = clampPage(url.searchParams.get("limit"), url.searchParams.get("offset"));
  const date = (url.searchParams.get("date") ?? "").slice(0, 10);
  const rawWhen = url.searchParams.get("when") ?? "";
  const when = rawWhen === "today" || rawWhen === "upcoming" || rawWhen === "past" ? rawWhen : "";
  const rawPayment = url.searchParams.get("payment") ?? "";
  const payment = ["paid", "unpaid", "refunded", "failed"].includes(rawPayment) ? rawPayment : "";
  const rawAssignment = url.searchParams.get("assignment") ?? "";
  const assignment = rawAssignment === "needs" || rawAssignment === "assigned" ? rawAssignment : "";
  const from = (url.searchParams.get("from") ?? "").slice(0, 10);
  const to = (url.searchParams.get("to") ?? "").slice(0, 10);
  const rows = (await getSql()`
    SELECT r.id, r.status, r.starts_at, r.created_at, r.group_size, r.customer_id, r.drink_option, r.booking_kind, r.area,
           r.occasion, r.special_requests, r.night_plan, r.assigned_wingman_id, r.venue_confirmation_status,
           cu.email AS customer_email,
           p.display_name AS customer_name,
           p.phone AS customer_phone,
           COALESCE(w.display_name, '') AS wingman_name,
           COALESCE(e.name, r.occasion) AS event_name,
           v.name AS venue_name,
           CASE
             WHEN e.image_url IS NOT NULL AND btrim(e.image_url) <> '' AND e.image_url !~* '^data:' THEN e.image_url
             WHEN v.hero_photo_url IS NOT NULL AND btrim(v.hero_photo_url) <> '' AND v.hero_photo_url !~* '^data:' THEN v.hero_photo_url
             ELSE ''
           END AS photo_url,
           q.subtotal_cents, q.customer_fee_cents, q.total_cents,
           p2.status AS payment_status, p2.amount_cents, p2.stripe_payment_intent_id,
           p2.stripe_checkout_session_id, s.status AS slot_status,
           b.night_pass_code AS pass_code,
           'not_configured' AS notification_status,
           r.event_id, r.arrived_at,
           aw.display_name AS assigned_name,
           aw.user_id AS assigned_user_id,
           (p.photo_url IS NOT NULL AND btrim(p.photo_url) <> '') AS customer_has_photo,
           substring(p.photo_url from ';seq=([0-9]{10,16});') AS customer_photo_seq,
           p.updated_at AS customer_updated_at,
           (wp.photo_url IS NOT NULL AND btrim(wp.photo_url) <> '') AS wingman_has_photo,
           substring(wp.photo_url from ';seq=([0-9]{10,16});') AS wingman_photo_seq,
           wp.updated_at AS wingman_updated_at,
           p2.id AS payment_id,
           COALESCE(p2.currency, 'usd') AS currency
    FROM booking_requests r
    JOIN auth_users cu ON cu.id = r.customer_id
    LEFT JOIN profiles p ON p.id = r.customer_id
    LEFT JOIN wingmen w ON w.id = COALESCE(r.assigned_wingman_id, r.requested_wingman_id)
    LEFT JOIN events e ON e.id = r.event_id
    LEFT JOIN venues v ON v.id = e.venue_id
    LEFT JOIN quotes q ON q.request_id = r.id
    LEFT JOIN wingmen aw ON aw.id = r.assigned_wingman_id
    LEFT JOIN profiles wp ON wp.id = aw.user_id
    LEFT JOIN LATERAL (
      SELECT id, status, amount_cents, currency, stripe_payment_intent_id, stripe_checkout_session_id, refunded_cents
      FROM payments
      WHERE request_id = r.id
      ORDER BY CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN 0 ELSE 1 END, created_at DESC
      LIMIT 1
    ) p2 ON true
    LEFT JOIN booking_slots s ON s.request_id = r.id
    LEFT JOIN bookings b ON b.request_id = r.id
    WHERE (
        COALESCE(r.is_test_fixture, false) = false
        OR ${assigned} <> ''
        OR ${pattern} <> ''
      )
      AND (${assigned} = '' OR r.assigned_wingman_id::text = ${assigned})
      AND (
        ${status} = ''
        OR (
          ${status} = 'pending_requests'
          AND r.status IN ('payment_pending', 'awaiting_wingman_assignment', 'wingman_assigned')
        )
        OR (
          ${status} <> 'pending_requests'
          AND (r.status::text = ${status} OR s.status::text = ${status})
        )
      )
      AND (
        ${payment} = ''
        OR (${payment} = 'paid' AND p2.status = 'paid')
        OR (${payment} = 'refunded' AND p2.status IN ('partially_refunded', 'refunded'))
        OR (${payment} = 'failed' AND p2.status IN ('failed', 'payment_failed'))
        OR (${payment} = 'unpaid' AND (p2.status IS NULL OR p2.status NOT IN ('paid', 'partially_refunded', 'refunded', 'failed', 'payment_failed')))
      )
      AND (${date} = '' OR to_char(r.starts_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') = ${date})
      AND (${from} = '' OR to_char(r.starts_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') >= ${from})
      AND (${to} = '' OR to_char(r.starts_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') <= ${to})
      AND (
        ${assignment} = ''
        OR (${assignment} = 'needs' AND r.assigned_wingman_id IS NULL)
        OR (${assignment} = 'assigned' AND r.assigned_wingman_id IS NOT NULL)
      )
      AND (
        ${when} = ''
        OR (${when} = 'today' AND to_char(r.starts_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') = to_char(now() AT TIME ZONE 'America/New_York', 'YYYY-MM-DD'))
        OR (${when} = 'upcoming' AND r.starts_at >= (timezone('America/New_York', now()))::date::timestamp AT TIME ZONE 'America/New_York')
        OR (${when} = 'past' AND r.starts_at < (timezone('America/New_York', now()))::date::timestamp AT TIME ZONE 'America/New_York')
      )
      AND (
        ${pattern} = ''
        OR r.id::text ILIKE ${pattern}
        OR b.night_pass_code ILIKE ${pattern}
        OR cu.email ILIKE ${pattern}
        OR p.display_name ILIKE ${pattern}
        OR p.phone ILIKE ${pattern}
        OR v.name ILIKE ${pattern}
        OR e.name ILIKE ${pattern}
        OR r.occasion ILIKE ${pattern}
        OR r.area ILIKE ${pattern}
        OR w.display_name ILIKE ${pattern}
      )
    ORDER BY r.created_at DESC, r.id
    LIMIT ${page.limit + 1} OFFSET ${page.offset}
  `) as Array<Record<string, unknown>>;
  const hasMore = rows.length > page.limit;
  const bookings = (hasMore ? rows.slice(0, page.limit) : rows).map((row) => {
    const customerId = row.customer_id ? String(row.customer_id) : "";
    const wingmanProfileId = row.assigned_user_id ? String(row.assigned_user_id) : "";
    const customerPhoto =
      row.customer_has_photo === true && customerId
        ? staffProfilePhotoUrl(
            customerId,
            profilePhotoVersion({
              seq: row.customer_photo_seq ? String(row.customer_photo_seq) : null,
              updatedAt: row.customer_updated_at instanceof Date || typeof row.customer_updated_at === "string" ? row.customer_updated_at : null,
            }),
          )
        : null;
    const wingmanPhoto =
      row.wingman_has_photo === true && wingmanProfileId
        ? staffProfilePhotoUrl(
            wingmanProfileId,
            profilePhotoVersion({
              seq: row.wingman_photo_seq ? String(row.wingman_photo_seq) : null,
              updatedAt: row.wingman_updated_at instanceof Date || typeof row.wingman_updated_at === "string" ? row.wingman_updated_at : null,
            }),
          )
        : null;
    delete row.customer_has_photo;
    delete row.customer_photo_seq;
    delete row.customer_updated_at;
    delete row.wingman_has_photo;
    delete row.wingman_photo_seq;
    delete row.wingman_updated_at;
    row.customer_photo_url = customerPhoto;
    row.wingman_photo_url = wingmanPhoto;
    row.wingman_profile_id = wingmanProfileId || null;
    return row;
  });
  return NextResponse.json({
    bookings,
    offset: page.offset,
    limit: page.limit,
    hasMore,
  });
}

export async function POST(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  let body: { requestId?: string; action?: string; reason?: string; amountCents?: number; wingmanId?: string } & Record<string, unknown>;
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Invalid request.", 400);
  }
  if (body.action === "create") {
    try {
      const result = await createAdminBooking(user, body);
      if (result.wingmanAssigned && result.hostName) {
        try {
          const { notifyAssignment } = await import("@/lib/email/booking-mail");
          await notifyAssignment(result.requestId, result.hostName);
        } catch (error) {
          console.error(`[operator-create-assign-mail] ${result.requestId} failed: ${error instanceof Error ? error.message : "unknown"}`);
        }
      }
      return NextResponse.json({ ok: true, ...result }, { status: 201 });
    } catch (error) {
      if (error instanceof AdminBookingError) return jsonError(error.message, error.status);
      console.error(`[operator-create-booking] failed: ${error instanceof Error ? error.message : "unknown"}`);
      return jsonError("That booking could not be created.", 500);
    }
  }
  const requestId = body.requestId ?? "";
  const action = body.action ?? "";
  const reason = String(body.reason ?? "").trim().slice(0, 400);
  if (!requestId || !["note", "confirm", "complete", "cancel", "refund_full", "refund_partial", "refund_age_policy", "reassign", "resend_notices"].includes(action)) {
    return jsonError("Choose a booking and an action.", 400);
  }
  if (reason.length < 3) return jsonError("Add a reason.", 400);

  const rows = (await getSql()`
    SELECT r.status, q.total_cents, p.stripe_payment_intent_id, p.status AS payment_status,
           p.amount_cents,
           COALESCE((SELECT SUM(sr.amount_cents) FROM stripe_refunds sr WHERE sr.request_id = r.id), 0)::int AS refunded_sum
    FROM booking_requests r
    LEFT JOIN quotes q ON q.request_id = r.id
    LEFT JOIN LATERAL (
      SELECT stripe_payment_intent_id, status, amount_cents FROM payments
      WHERE request_id = r.id
      ORDER BY CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN 0 ELSE 1 END, created_at DESC
      LIMIT 1
    ) p ON true
    WHERE r.id = ${requestId}::uuid
    ORDER BY q.created_at DESC NULLS LAST
    LIMIT 1
  `) as Array<{
    status: string;
    total_cents: number | null;
    amount_cents: number | null;
    stripe_payment_intent_id: string | null;
    payment_status: string | null;
    refunded_sum: number;
  }>;
  const row = rows[0];
  if (!row) return jsonError("Booking not found.", 404);

  if (action === "note") {
    await getSql()`
      INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
      VALUES (${requestId}::uuid, ${user.id}::uuid, 'note', ${reason})
    `;
    return NextResponse.json({ ok: true });
  }

  if (action === "resend_notices") {
    // Retry customer mail for this booking. Every send is deduped per booking + kind and only an
    // `accepted` delivery blocks a resend, so a failed send can be retried without a duplicate.
    const state = (await getSql()`
      SELECT r.status, r.venue_confirmation_status, r.order_id,
             EXISTS (SELECT 1 FROM payments p WHERE p.request_id = r.id AND p.status IN ('paid', 'partially_refunded', 'refunded')) AS paid
      FROM booking_requests r WHERE r.id = ${requestId}::uuid LIMIT 1
    `) as Array<{ status: string; venue_confirmation_status: string; order_id: string | null; paid: boolean }>;
    const s0 = state[0];
    const sent: string[] = [];
    const failed: string[] = [];
    const mail = await import("@/lib/email/booking-mail");
    const track = async (label: string, run: () => Promise<{ sent: boolean } | null | void>) => {
      try {
        const out = await run();
        if (out && "sent" in out && out.sent) sent.push(label);
        else if (out) failed.push(label);
      } catch {
        failed.push(label);
      }
    };
    if (s0?.paid) await track("payment_received", () => mail.notifyPaymentConfirmed(s0.order_id, requestId));
    if (s0?.venue_confirmation_status === "confirmed" || s0?.venue_confirmation_status === "declined") {
      const kind = s0.venue_confirmation_status as "confirmed" | "declined";
      await track(`venue_${kind}`, () => mail.notifyVenueStatus(requestId, kind));
    }
    if (s0?.status === "confirmed") await track("booking_confirmed", async () => { await mail.notifyBookingConfirmed(requestId); });
    await getSql()`
      INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
      VALUES (${requestId}::uuid, ${user.id}::uuid, 'resend_notices', ${reason})
    `;
    return NextResponse.json({ ok: true, sent, failed });
  }

  if (action === "reassign") {
    const { assignWingmanAfterPay } = await import("@/lib/orders/assign");
    const { withUserContext } = await import("@/lib/db");
    let assigned: Awaited<ReturnType<typeof assignWingmanAfterPay>>;
    try {
      assigned = await withUserContext(user, (client) =>
        assignWingmanAfterPay(client, {
          requestId,
          wingmanId: body.wingmanId ?? "",
          actorId: user.id,
          expectedAssigneeId: Object.prototype.hasOwnProperty.call(body, "expectedAssigneeId") ? String(body.expectedAssigneeId ?? "") : undefined,
        }),
      );
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "That Wingman could not be assigned.", 409);
    }
    if (assigned.ok !== true) return jsonError("That Wingman could not be assigned.", 409);
    const saved = assigned;
    if (!saved.unchanged) {
      await getSql()`
        INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
        VALUES (${requestId}::uuid, ${user.id}::uuid, 'reassign', ${reason || "Assigned from Bookings"})
      `;
    }
    // Best effort: a mail failure never blocks the assignment.
    let notified = false;
    try {
      if (saved.hostName && !saved.unchanged) {
        const { mailNotice, notifyAssignment } = await import("@/lib/email/booking-mail");
        const mail = await notifyAssignment(requestId, saved.hostName);
        const notice = mailNotice(mail);
        notified = notice.sent;
        return NextResponse.json({
          ok: true,
          notified,
          unchanged: false,
          notification: notice.reason,
        });
      }
    } catch (error) {
      console.error(`[operator-assign-mail] ${requestId} failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
    return NextResponse.json({
      ok: true,
      notified,
      unchanged: Boolean(saved.unchanged),
      notification: saved.unchanged ? "duplicate" : notified ? "sent" : "not_sent",
    });
  }

  if (action === "confirm") {
    const { withUserContext } = await import("@/lib/db");
    // Confirm never writes payment state. It requires an assigned Wingman AND a Stripe-paid payment row.
    const outcome = await withUserContext(user, async (client) => {
      const check = await client.query<{ status: string; paid: boolean }>(
        `SELECT r.status,
                EXISTS (SELECT 1 FROM payments p WHERE p.request_id = r.id AND p.status = 'paid') AS paid
         FROM booking_requests r
         WHERE r.id = $1
         FOR UPDATE OF r`,
        [requestId],
      );
      const current = check.rows[0];
      if (!current) return { ok: false as const, error: "Booking not found." };
      const gate = confirmBookingGate({ bookingStatus: current.status, paymentStatus: current.paid ? "paid" : null });
      if (!gate.ok) return gate;
      const result = await client.query<{ id: string }>(
        `UPDATE booking_requests SET status = 'confirmed', updated_at = now()
         WHERE id = $1 AND status = 'wingman_assigned'
         RETURNING id`,
        [requestId],
      );
      if (result.rows.length === 0) {
        return { ok: false as const, error: "Confirm only after a Wingman is assigned. Assignment and confirmation stay separate." };
      }
      await client.query(`UPDATE bookings SET status = 'confirmed' WHERE request_id = $1`, [requestId]);
      return { ok: true as const };
    });
    if (!outcome.ok) return jsonError(outcome.error, 409);
    await getSql()`
      INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
      VALUES (${requestId}::uuid, ${user.id}::uuid, 'confirm', ${reason})
    `;
    recordProductEvent(serverEvent({ name: "booking_confirmed", bookingId: requestId, userId: user.id, dedupeKey: `booking_confirmed:${requestId}` }));
    try {
      const { notifyBookingConfirmed } = await import("@/lib/email/booking-mail");
      const { deliverBookingNotices } = await import("@/lib/sms/deliver");
      await notifyBookingConfirmed(requestId);
      await deliverBookingNotices(requestId);
    } catch (error) {
      console.error(`[operator-confirm-mail] ${requestId} failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "complete") {
    const updated = (await getSql()`
      UPDATE booking_requests SET status = 'completed', updated_at = now()
      WHERE id = ${requestId}::uuid AND status IN ('paid', 'confirmed', 'in_progress')
      RETURNING id
    `) as Array<{ id: string }>;
    if (updated.length === 0) return jsonError("Only a paid, confirmed, or in-progress booking can be marked completed.", 409);
    await getSql()`
      INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
      VALUES (${requestId}::uuid, ${user.id}::uuid, 'complete', ${reason})
    `;
    recordProductEvent(serverEvent({ name: "booking_completed", bookingId: requestId, userId: user.id, dedupeKey: `booking_completed:${requestId}` }));
    const { releaseCompletionPayout } = await import("@/lib/payments/release-payout");
    const payout = await releaseCompletionPayout(requestId);
    return NextResponse.json({ ok: true, payout });
  }

  if (action === "cancel") {
    const prior = (await getSql()`
      SELECT r.status,
             EXISTS (SELECT 1 FROM payments p WHERE p.request_id = r.id AND p.status IN ('paid', 'partially_refunded')) AS stripe_paid,
             (SELECT COALESCE(SUM(p.refunded_cents), 0)::int FROM payments p WHERE p.request_id = r.id) AS refunded_cents
      FROM booking_requests r WHERE r.id = ${requestId}::uuid LIMIT 1
    `) as Array<{ status: string; stripe_paid: boolean; refunded_cents: number }>;
    const priorStatus = prior[0]?.status ?? "";
    if (!canCancelStatus(priorStatus)) {
      return jsonError(`A ${priorStatus || "missing"} booking cannot be canceled.`, 409);
    }
    const canceled = (await getSql()`
      UPDATE booking_requests SET status = 'cancelled', updated_at = now()
      WHERE id = ${requestId}::uuid
        AND status IN ('draft', 'payment_pending', 'paid', 'awaiting_wingman_assignment', 'wingman_assigned', 'confirmed')
      RETURNING id
    `) as Array<{ id: string }>;
    if (canceled.length === 0) return jsonError("That booking changed. Reload and try again.", 409);
    await getSql()`UPDATE booking_slots SET status = 'cancelled_admin', updated_at = now() WHERE request_id = ${requestId}::uuid`;
    recordProductEvent(serverEvent({ name: "booking_cancelled", bookingId: requestId, userId: user.id, dedupeKey: `booking_cancelled:${requestId}` }));
    cancelRetention(requestId);
    // Paid bookings need the refund workflow. Cancel never moves money.
    const refundReminder = cancelRefundReminder({
      stripePaid: Boolean(prior[0]?.stripe_paid),
      refundedCents: prior[0]?.refunded_cents ?? 0,
    });
    if (priorStatus !== "draft" && priorStatus !== "payment_pending") {
      try {
        const { notifyBookingCancelled } = await import("@/lib/email/booking-mail");
        await notifyBookingCancelled(requestId);
      } catch (error) {
        console.error(`[operator-cancel-mail] ${requestId} failed: ${error instanceof Error ? error.message : "unknown"}`);
      }
    }
    await getSql()`
      INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
      VALUES (${requestId}::uuid, ${user.id}::uuid, 'cancel', ${reason})
    `;
    return NextResponse.json({
      ok: true,
      verified: false,
      refundRequired: refundReminder != null,
      refundReminder,
    });
  }

  if (action === "refund_age_policy") {
    // Underage guest denied entry: 50% refund, admin action, paid bookings only.
    const paidRows = (await getSql()`
      SELECT p.id, p.status, p.refunded_cents, p.stripe_payment_intent_id
      FROM payments p
      WHERE p.request_id = ${requestId}::uuid AND p.status IN ('paid', 'partially_refunded')
      LIMIT 1
    `) as Array<{ id: string; status: string; refunded_cents: number | null; stripe_payment_intent_id: string | null }>;
    const payment = paidRows[0];
    if (!payment) return jsonError("Only a paid booking can receive an age-policy refund.", 409);
    if (!payment.stripe_payment_intent_id) return jsonError("There is no Stripe payment to refund.", 409);
    const total = Number(row.total_cents ?? 0);
    const amount = ageDeniedRefundCents(total);
    if (total < 1 || amount < 1) return jsonError("Refund amount is not valid.", 400);
    if (Number(payment.refunded_cents ?? 0) > 0) return jsonError("This booking has already been refunded.", 409);
    const stripe = getStripeClient();
    const ageGate = await assertRefundableTestPayment(payment.stripe_payment_intent_id);
    if (!ageGate.ok) return jsonError(ageGate.error, ageGate.status);
    const refund = await stripe.refunds.create(
      { payment_intent: payment.stripe_payment_intent_id, amount },
      { idempotencyKey: `age-policy-${requestId}` },
    );
    await getSql()`
      INSERT INTO stripe_refunds (request_id, stripe_refund_id, amount_cents, reason)
      VALUES (${requestId}::uuid, ${refund.id}, ${amount}, ${"age_policy_denied_entry"})
      ON CONFLICT (stripe_refund_id) DO NOTHING
    `;
    await getSql()`UPDATE booking_slots SET status = 'partially_refunded', updated_at = now() WHERE request_id = ${requestId}::uuid`;
    await getSql()`UPDATE payments SET refunded_cents = refunded_cents + ${amount}, status = 'partially_refunded', updated_at = now() WHERE request_id = ${requestId}::uuid`;
    recordProductEvent(
      serverEvent({
        name: "refund_issued",
        bookingId: requestId,
        userId: user.id,
        amountCents: amount,
        dedupeKey: `refund_issued:${requestId}:${amount}`,
      }),
    );
    await getSql()`
      INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
      VALUES (${requestId}::uuid, ${user.id}::uuid, 'refund_age_policy', ${`age_policy_denied_entry: ${reason}`})
    `;
    return NextResponse.json({ ok: true, refundedCents: amount, reason: "age_policy_denied_entry" });
  }

  if (action === "refund_full" || action === "refund_partial") {
    const charged = Number(row.amount_cents ?? 0);
    const quoted = Number(row.total_cents ?? 0);
    const plan = planRefund({
      action,
      totalCents: charged > 0 ? charged : quoted,
      refundedCents: Number(row.refunded_sum ?? 0),
      requestedCents: body.amountCents,
      paymentStatus: row.payment_status,
      hasPaymentIntent: Boolean(row.stripe_payment_intent_id),
    });
    if (!plan.ok) return jsonError(plan.error, plan.status);
    const amount = plan.amountCents;
    const gate = await assertRefundableTestPayment(row.stripe_payment_intent_id as string);
    if (!gate.ok) return jsonError(gate.error, gate.status);
    const stripe = getStripeClient();
    let refund;
    try {
      // Same booking + same refunded-so-far + same amount reuses the original Stripe refund (double-click safe).
      refund = await stripe.refunds.create(
        { payment_intent: row.stripe_payment_intent_id as string, amount },
        { idempotencyKey: refundIdempotencyKey(requestId, Number(row.refunded_sum ?? 0), amount) },
      );
    } catch (error) {
      console.error(`[operator-refund] ${requestId} stripe error: ${error instanceof Error ? error.message : "unknown"}`);
      return jsonError("Stripe could not create that refund. Nothing was recorded; check the payment in Stripe.", 502);
    }
    const outcome = refundOutcome(refund.status);
    if (outcome === "failed") return jsonError("Stripe reported the refund as failed. Nothing was recorded.", 502);
    const inserted = (await getSql()`
      INSERT INTO stripe_refunds (request_id, stripe_refund_id, amount_cents, reason)
      VALUES (${requestId}::uuid, ${refund.id}, ${amount}, ${reason})
      ON CONFLICT (stripe_refund_id) DO NOTHING
      RETURNING id
    `) as Array<{ id: string }>;
    const duplicate = inserted.length === 0;
    // Money state changes only once Stripe confirms `succeeded`. A pending refund stays pending
    // (customer keeps seeing "paid") until the charge.refunded webhook or a retry sees it succeed.
    if (outcome === "completed") {
      // Re-read the ledger after our insert so two concurrent requests can never clobber each other.
      const ledger = (await getSql()`
        SELECT COALESCE(SUM(amount_cents), 0)::int AS refunded FROM stripe_refunds WHERE request_id = ${requestId}::uuid
      `) as Array<{ refunded: number }>;
      const refundedNow = Number(ledger[0]?.refunded ?? 0);
      const total = Number(row.total_cents ?? 0);
      const full = refundedNow >= total;
      await getSql()`UPDATE payments SET refunded_cents = ${Math.min(refundedNow, total)}, status = ${full ? "refunded" : "partially_refunded"}, updated_at = now() WHERE request_id = ${requestId}::uuid`;
      await getSql()`UPDATE booking_slots SET status = ${full ? "refunded" : "partially_refunded"}, updated_at = now() WHERE request_id = ${requestId}::uuid`;
      if (full) {
        await getSql()`UPDATE booking_requests SET status = 'refunded', updated_at = now() WHERE id = ${requestId}::uuid AND status <> 'refunded'`;
        cancelRetention(requestId);
      }
      if (!duplicate) {
        recordProductEvent(
          serverEvent({
            name: "refund_issued",
            bookingId: requestId,
            userId: user.id,
            amountCents: amount,
            dedupeKey: `refund_issued:${requestId}:${amount}:${refund.id}`,
          }),
        );
        try {
          const { notifyRefund } = await import("@/lib/email/booking-mail");
          await notifyRefund(requestId, { amountCents: amount, full, stripeRefundId: refund.id });
        } catch (error) {
          console.error(`[operator-refund-mail] ${requestId} failed: ${error instanceof Error ? error.message : "unknown"}`);
        }
      }
    }
    if (!duplicate) {
      await getSql()`
        INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
        VALUES (${requestId}::uuid, ${user.id}::uuid, ${action}, ${reason})
      `;
    }
    return NextResponse.json({
      ok: true,
      verified: outcome === "completed",
      refundStatus: outcome,
      refundedCents: amount,
      duplicate,
      remainingRefundableCents: plan.remainingAfterCents,
    });
  }

  await getSql()`
    INSERT INTO booking_admin_actions (request_id, admin_user_id, action, reason)
    VALUES (${requestId}::uuid, ${user.id}::uuid, ${action}, ${reason})
  `;
  return NextResponse.json({ ok: true, verified: false });
}
