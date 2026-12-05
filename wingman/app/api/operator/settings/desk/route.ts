import { isProductAdmin } from "@/lib/auth/permissions";
import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { integrationStatus } from "@/lib/admin/settings-status";
import { fixedPartySize } from "@/lib/catalog/party-size";
import {
  explicitListingPrice,
  listingInheritsCategory,
  resolveListingPriceCents,
} from "@/lib/catalog/pricing";
import { withUserContext } from "@/lib/db";
import { writeAudit } from "@/lib/marketplace/audit";
import { channelStatus } from "@/lib/notifications/ops-notify";
import { livePaymentsFlagEnabled, readStripeEnv } from "@/lib/payments/env";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;
const FARE_SLUGS = ["nightclub", "dinner", "yacht"] as const;
type FareSlug = (typeof FARE_SLUGS)[number];

function stamp(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function dollarsToCents(raw: unknown): number | null {
  const text = String(raw ?? "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  if (!Number.isInteger(cents) || cents < 100 || cents > 5_000_000) return null;
  return cents;
}

function httpPhoto(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return /^https?:\/\//i.test(text) ? text : null;
}

function maskRecipient(value: string): string {
  if (value.includes("@")) {
    const [name, domain] = value.split("@");
    return `${(name || "?").slice(0, 1)}•••@${domain}`;
  }
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 4) return `•••${digits.slice(-2)}`;
  return "Hidden";
}

function fareRule(slug: FareSlug, cents: number, maxGuests: number | null) {
  const fixed = fixedPartySize(slug);
  return {
    basis: "per booking",
    guests: fixed != null ? `Exactly ${fixed} guest` : `Up to ${maxGuests ?? 2} guests`,
    currency: "usd",
    cents,
  };
}

function categoryWhere(slug: FareSlug): string {
  if (slug === "nightclub") return `lower(COALESCE(experience_category, '')) IN ('nightclub', 'nightlife')`;
  return `lower(COALESCE(experience_category, '')) = '${slug}'`;
}

async function loadDesk(user: Parameters<typeof withUserContext>[0], listingQuery: string) {
  return withUserContext(user, async (client) => {
    const catalog = await client.query(
      `SELECT id, slug, name, price_cents, price_type, max_guests, updated_at
       FROM experience_catalog
       WHERE slug IN ('nightclub', 'dinner', 'yacht')
       ORDER BY sort_order`,
    );
    const counts = await client.query(
      `SELECT lower(COALESCE(experience_category, '')) AS category,
              experience_price_cents,
              admin_locked_fields
       FROM events
       WHERE merged_into_id IS NULL
         AND lower(COALESCE(experience_category, '')) IN ('nightclub', 'nightlife', 'dinner', 'yacht')`,
    );
    const settings = await client.query(
      `SELECT customer_fee_bps, supplier_commission_bps, min_booking_cents, stripe_mode, updated_at
       FROM marketplace_settings WHERE id = 'default'`,
    );
    const launch = await client.query(
      `SELECT bookings_paused, pause_reason, updated_at FROM launch_controls WHERE id = true`,
    );
    const staff = await client.query(
      `SELECT p.id, COALESCE(NULLIF(p.display_name, ''), 'Staff') AS display_name, p.role::text AS role
       FROM profiles p
       WHERE p.role IN ('partner', 'admin', 'owner')
       ORDER BY CASE p.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, p.display_name
       LIMIT 40`,
    );
    const audit = await client.query(
      `SELECT a.action, a.entity_type, a.entity_id, a.from_state, a.to_state, a.created_at,
              COALESCE(NULLIF(pr.display_name, ''), 'Staff') AS actor
       FROM audit_events a
       LEFT JOIN profiles pr ON pr.id = a.actor_id
       ORDER BY a.created_at DESC
       LIMIT 40`,
    );
    let deliveries: Array<Record<string, unknown>> = [];
    try {
      const notes = await client.query(
        `SELECT channel, kind, status, last_error, recipient, updated_at
         FROM notification_deliveries
         ORDER BY updated_at DESC
         LIMIT 12`,
      );
      deliveries = notes.rows as Array<Record<string, unknown>>;
    } catch {
      deliveries = [];
    }
    let sync: Array<Record<string, unknown>> = [];
    try {
      const runs = await client.query(
        `SELECT s.slug, last.status, last.started_at
         FROM event_sources s
         LEFT JOIN LATERAL (
           SELECT status, started_at FROM sync_runs WHERE source_id = s.id ORDER BY started_at DESC LIMIT 1
         ) last ON true
         ORDER BY s.slug`,
      );
      sync = runs.rows as Array<Record<string, unknown>>;
    } catch {
      sync = [];
    }
    const pattern = listingQuery.trim().slice(0, 80);
    const listings = await client.query(
      `SELECT e.id, e.name, e.experience_category, e.experience_price_cents, e.experience_currency,
              e.updated_at, e.discovery_status, e.hidden_at, e.external_id, e.admin_locked_fields,
              v.name AS venue_name,
              CASE
                WHEN e.image_url ~* '^https?://' THEN e.image_url
                WHEN v.hero_photo_url ~* '^https?://' THEN v.hero_photo_url
                ELSE ''
              END AS photo
       FROM events e
       JOIN venues v ON v.id = e.venue_id
       WHERE e.merged_into_id IS NULL
         AND ($1 = '' OR e.name ILIKE $1 OR v.name ILIKE $1)
       ORDER BY e.updated_at DESC NULLS LAST
       LIMIT 40`,
      [pattern ? `%${pattern.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : ""],
    );
    return {
      catalog: catalog.rows as Array<Record<string, unknown>>,
      counts: counts.rows as Array<Record<string, unknown>>,
      settings: (settings.rows[0] ?? null) as Record<string, unknown> | null,
      launch: (launch.rows[0] ?? null) as Record<string, unknown> | null,
      staff: staff.rows as Array<Record<string, unknown>>,
      audit: audit.rows as Array<Record<string, unknown>>,
      deliveries,
      sync,
      listings: listings.rows as Array<Record<string, unknown>>,
    };
  });
}

function inheritStats(slug: FareSlug, rows: Array<Record<string, unknown>>, catalogCents: number) {
  const mine = rows.filter((row) => {
    const category = String(row.category || "");
    if (slug === "nightclub") return category === "nightclub" || category === "nightlife";
    return category === slug;
  });
  let inherit = 0;
  let custom = 0;
  for (const row of mine) {
    const stored = row.experience_price_cents == null ? null : Number(row.experience_price_cents);
    const inherits = listingInheritsCategory({
      slug,
      experiencePriceCents: stored,
      catalogPriceCents: catalogCents,
      explicitOverride: explicitListingPrice(row.admin_locked_fields),
    });
    if (inherits) inherit += 1;
    else custom += 1;
  }
  return { inherit, custom };
}

export async function GET(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const q = new URL(request.url).searchParams.get("q") ?? "";
  const data = await loadDesk(user, q);
  const stripe = readStripeEnv();
  const integrations = integrationStatus();
  const channels = channelStatus();
  const prices = FARE_SLUGS.map((slug) => {
    const row = data.catalog.find((item) => String(item.slug) === slug);
    const cents = row ? Number(row.price_cents) : 0;
    const stats = inheritStats(slug, data.counts, cents);
    const rule = fareRule(slug, cents, row?.max_guests == null ? null : Number(row.max_guests));
    return {
      slug,
      id: row ? String(row.id) : null,
      label: slug === "nightclub" ? "Nightclubs" : slug === "dinner" ? "Dinners" : "Yachts",
      amountCents: cents,
      currency: "usd",
      basis: rule.basis,
      guests: rule.guests,
      priceType: "per_booking",
      updatedAt: stamp(row?.updated_at),
      inheritCount: stats.inherit,
      customCount: stats.custom,
    };
  });
  const catalogMap = Object.fromEntries(prices.map((row) => [row.slug, row.amountCents]));
  const sentEmail = data.deliveries.some((row) => row.channel === "email" && row.status === "sent");
  const sentSms = data.deliveries.some((row) => row.channel === "sms" && row.status === "sent");
  return NextResponse.json({
    canEditPrices: true,
    canEditFees: isProductAdmin(user),
    canEditStaff: false,
    prices,
    listings: data.listings.map((row) => {
      const slug = String(row.experience_category || "");
      const stored = row.experience_price_cents == null ? null : Number(row.experience_price_cents);
      const catalogCents = catalogMap[slug === "nightlife" ? "nightclub" : slug] ?? null;
      const explicit = explicitListingPrice(row.admin_locked_fields);
      const inherits = listingInheritsCategory({
        slug,
        experiencePriceCents: stored,
        catalogPriceCents: catalogCents,
        explicitOverride: explicit,
      });
      const effective = resolveListingPriceCents({
        slug,
        experiencePriceCents: stored,
        catalogPriceCents: catalogCents,
        explicitOverride: explicit,
      });
      return {
        id: String(row.id),
        name: String(row.name || "Listing"),
        venueName: String(row.venue_name || ""),
        category: slug,
        photo: httpPhoto(row.photo),
        currency: String(row.experience_currency || "usd"),
        amountCents: effective,
        storedCents: stored,
        mode: inherits ? "category" : "custom",
        explicit,
        updatedAt: stamp(row.updated_at),
        visibility: row.hidden_at ? "Archived" : String(row.discovery_status || "draft"),
        manual: String(row.external_id || "").startsWith("ADM-"),
      };
    }),
    availability: {
      paused: data.launch?.bookings_paused === true,
      reason: data.launch?.pause_reason ? String(data.launch.pause_reason) : "",
      updatedAt: stamp(data.launch?.updated_at),
      scope: "Pausing stops new bookings. Paid bookings stay in place. This does not refund anyone.",
      minBookingCents: data.settings ? Number(data.settings.min_booking_cents ?? 0) : null,
      minUpdatedAt: stamp(data.settings?.updated_at),
    },
    notifications: {
      emailConfigured: channels.email,
      smsConfigured: channels.sms,
      emailVerified: sentEmail,
      smsVerified: sentSms,
      emailMissing: integrations.email.missing,
      smsMissing: integrations.sms.missing,
      recent: data.deliveries.map((row) => ({
        channel: String(row.channel || ""),
        kind: String(row.kind || ""),
        status: String(row.status || ""),
        error: row.last_error ? String(row.last_error) : null,
        recipient: maskRecipient(String(row.recipient || "")),
        at: stamp(row.updated_at),
      })),
    },
    business: {
      market: "Miami",
      timezone: "America/New_York",
      stripeMode: data.settings?.stripe_mode ? String(data.settings.stripe_mode) : "test",
      customerFeeBps: data.settings ? Number(data.settings.customer_fee_bps ?? 0) : 0,
      supplierCommissionBps: data.settings ? Number(data.settings.supplier_commission_bps ?? 0) : 0,
      minBookingCents: data.settings ? Number(data.settings.min_booking_cents ?? 0) : 0,
      updatedAt: stamp(data.settings?.updated_at),
    },
    staff: data.staff.map((row) => ({
      id: String(row.id),
      name: String(row.display_name || "Staff"),
      role: String(row.role || ""),
    })),
    connections: {
      stripeMode: stripe.ok ? stripe.value.mode : "unconfigured",
      livePayments: livePaymentsFlagEnabled(),
      stripeConfigured: integrations.stripe.configured,
      emailConfigured: integrations.email.configured,
      emailVerified: sentEmail,
      smsConfigured: integrations.sms.configured,
      smsVerified: sentSms,
      ticketmasterConfigured: integrations.ticketmaster.configured,
      eventSyncConfigured: integrations.eventSyncSecret.configured,
      sync: data.sync.map((row) => ({
        slug: row.slug ? String(row.slug) : "",
        status: row.status ? String(row.status) : "",
        started_at: row.started_at ? String(row.started_at) : "",
      })),
      note: "Live payments are not switched on here.",
    },
    activity: data.audit.map((row) => ({
      actor: String(row.actor || "Staff"),
      action: String(row.action || ""),
      entityType: String(row.entity_type || ""),
      entityId: String(row.entity_id || ""),
      fromState: row.from_state ? String(row.from_state) : null,
      toState: row.to_state ? String(row.to_state) : null,
      at: stamp(row.created_at),
    })),
  });
}

function staleSql(index: number): string {
  return `($${index}::timestamptz IS NOT NULL AND date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $${index}::timestamptz))`;
}

export async function POST(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError("Invalid request.", 400);
  }
  const action = String(body.action ?? "");
  try {
    if (action === "save_price") {
      const slug = String(body.slug ?? "");
      if (!FARE_SLUGS.includes(slug as FareSlug)) return jsonError("Choose Nightclub, Dinner, or Yacht.", 400);
      const cents = dollarsToCents(body.amount);
      if (cents == null) return jsonError("Enter a price with dollars and cents, at least $1.", 400);
      const expected = String(body.expectedUpdatedAt ?? "");
      if (!expected) return jsonError("Reload this price before saving.", 409);
      const saved = await withUserContext(user, async (client) => {
        const updated = await client.query(
          `UPDATE experience_catalog
           SET price_cents = $2, price_type = 'per_booking', updated_at = now()
           WHERE slug = $1 AND ${staleSql(3)}
           RETURNING id, price_cents, updated_at`,
          [slug, cents, expected],
        );
        if (!updated.rows[0]) {
          const exists = await client.query(`SELECT id FROM experience_catalog WHERE slug = $1`, [slug]);
          if (exists.rows[0]) {
            throw Object.assign(new Error("This price was saved somewhere else. Reload, then save again. Your amount is still in the form."), { status: 409 });
          }
          throw new Error("That category price was not found.");
        }
        await writeAudit(client, {
          actorId: user.id,
          entityType: "experience_catalog",
          entityId: String(updated.rows[0].id),
          action: "update_price",
          payload: { slug, priceCents: cents },
        });
        const impact = await client.query(
          `SELECT count(*)::int AS n FROM events
           WHERE merged_into_id IS NULL AND ${categoryWhere(slug as FareSlug)}
             AND (experience_price_cents IS NULL OR NOT (COALESCE(admin_locked_fields, '[]'::jsonb) ? 'experiencePrice'))`,
        );
        return { updatedAt: stamp(updated.rows[0].updated_at), inheritTouched: Number(impact.rows[0]?.n ?? 0) };
      });
      return NextResponse.json({ ok: true, ...saved, note: "Custom listing prices were not changed." });
    }

    if (action === "save_listing" || action === "clear_listing") {
      const id = String(body.id ?? "");
      if (!UUID.test(id)) return jsonError("Choose a listing.", 400);
      const expected = String(body.expectedUpdatedAt ?? "");
      if (!expected) return jsonError("Reload this listing before saving.", 409);
      const clearing = action === "clear_listing";
      const cents = clearing ? null : dollarsToCents(body.amount);
      if (!clearing && cents == null) return jsonError("Enter a price with dollars and cents, at least $1.", 400);
      const saved = await withUserContext(user, async (client) => {
        const updated = await client.query(
          `UPDATE events
           SET experience_price_cents = $2,
               admin_locked_fields = (
                 SELECT COALESCE(jsonb_agg(value), '[]'::jsonb)
                 FROM (
                   SELECT value
                   FROM jsonb_array_elements_text(COALESCE(admin_locked_fields, '[]'::jsonb)) AS value
                   WHERE value <> 'experiencePrice'
                   UNION ALL
                   SELECT 'experiencePrice' WHERE $3::boolean
                 ) locked
               ),
               updated_at = now()
           WHERE id = $1::uuid AND ${staleSql(4)}
           RETURNING id, updated_at, experience_price_cents`,
          [id, cents, !clearing, expected],
        );
        if (!updated.rows[0]) {
          const exists = await client.query(`SELECT id FROM events WHERE id = $1::uuid`, [id]);
          if (exists.rows[0]) {
            throw Object.assign(new Error("This listing was saved somewhere else. Reload, then save again. Your amount is still in the form."), { status: 409 });
          }
          throw new Error("That listing was not found.");
        }
        await writeAudit(client, {
          actorId: user.id,
          entityType: "event",
          entityId: id,
          action: clearing ? "use_category_price" : "update_listing_price",
          payload: { priceCents: cents },
        });
        return { updatedAt: stamp(updated.rows[0].updated_at) };
      });
      return NextResponse.json({ ok: true, ...saved });
    }

    if (action === "save_availability") {
      const pause = body.paused === true;
      const reason = String(body.reason ?? "").trim().slice(0, 400);
      if (reason.length < 3) return jsonError("Add a reason before saving.", 400);
      const expected = String(body.expectedUpdatedAt ?? "");
      if (!expected) return jsonError("Reload availability before saving.", 409);
      const saved = await withUserContext(user, async (client) => {
        const updated = await client.query(
          `UPDATE launch_controls
           SET bookings_paused = $1, pause_reason = $2, updated_at = now()
           WHERE id = true AND ${staleSql(3)}
           RETURNING updated_at, bookings_paused`,
          [pause, reason, expected],
        );
        if (!updated.rows[0]) {
          throw Object.assign(new Error("Availability was saved somewhere else. Reload, then save again."), { status: 409 });
        }
        await writeAudit(client, {
          actorId: user.id,
          entityType: "launch_controls",
          entityId: "default",
          action: pause ? "pause_bookings" : "resume_bookings",
          toState: pause ? "paused" : "open",
          payload: { reason },
        });
        return { updatedAt: stamp(updated.rows[0].updated_at), paused: updated.rows[0].bookings_paused === true };
      });
      return NextResponse.json({ ok: true, ...saved });
    }

    if (action === "save_fees" || action === "save_minimum") {
      if (!isProductAdmin(user)) return jsonError("Only the product admin can change fees.", 403);
      const expected = String(body.expectedUpdatedAt ?? "");
      if (!expected) return jsonError("Reload business details before saving.", 409);
      const saved = await withUserContext(user, async (client) => {
        if (action === "save_minimum") {
          const cents = dollarsToCents(body.amount);
          if (cents == null) return null;
          const updated = await client.query(
            `UPDATE marketplace_settings
             SET min_booking_cents = $1, updated_at = now()
             WHERE id = 'default' AND stripe_mode = 'test' AND ${staleSql(2)}
             RETURNING updated_at`,
            [cents, expected],
          );
          if (!updated.rows[0]) {
            throw Object.assign(new Error("Business details were saved somewhere else. Reload, then save again."), { status: 409 });
          }
          await writeAudit(client, {
            actorId: user.id,
            entityType: "marketplace_settings",
            entityId: "default",
            action: "min_booking",
            payload: { minBookingCents: cents },
          });
          return stamp(updated.rows[0].updated_at);
        }
        const customer = Number(body.customerFeeBps);
        const supplier = Number(body.supplierCommissionBps);
        if (!Number.isInteger(customer) || !Number.isInteger(supplier) || customer < 0 || supplier < 0 || customer > 5000 || supplier > 5000) {
          throw new Error("Fees must be whole basis points from 0 to 5000.");
        }
        const updated = await client.query(
          `UPDATE marketplace_settings
           SET customer_fee_bps = $1, supplier_commission_bps = $2, updated_at = now()
           WHERE id = 'default' AND stripe_mode = 'test' AND ${staleSql(3)}
           RETURNING updated_at`,
          [customer, supplier, expected],
        );
        if (!updated.rows[0]) {
          throw Object.assign(new Error("Business details were saved somewhere else. Reload, then save again."), { status: 409 });
        }
        await writeAudit(client, {
          actorId: user.id,
          entityType: "marketplace_settings",
          entityId: "default",
          action: "fees",
          payload: { customerFeeBps: customer, supplierCommissionBps: supplier },
        });
        return stamp(updated.rows[0].updated_at);
      });
      if (action === "save_minimum" && saved == null) return jsonError("Enter a minimum of at least $1.", 400);
      return NextResponse.json({ ok: true, updatedAt: saved });
    }

    return jsonError("Unknown settings action.", 400);
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 400;
    return jsonError(error instanceof Error ? error.message : "That setting could not be saved.", status === 409 ? 409 : 400);
  }
}
