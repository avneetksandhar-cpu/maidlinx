import { getSql } from "@/lib/neon";

/**
 * Staff report. Collected uses the payment date. Refunded uses the refund date.
 * One successful payment per booking, so a retry or a second webhook row is not added twice.
 * Amounts are real database rows. An empty period is a real zero.
 */

export type ReportPeriod = "today" | "week" | "month" | "custom";

export type ReportPaymentRow = {
  id: string;
  requestId: string;
  reference: string;
  customerName: string;
  venueName: string;
  eventName: string;
  category: string;
  categoryLabel: string;
  currency: string;
  collectedCents: number;
  status: string;
  bookingStatus: string;
  paidAt: string;
};

export type ReportRefundRow = {
  id: string;
  requestId: string;
  reference: string;
  customerName: string;
  venueName: string;
  eventName: string;
  category: string;
  categoryLabel: string;
  currency: string;
  refundedCents: number;
  reason: string;
  refundedAt: string;
};

export type ReportCategory = {
  key: string;
  label: string;
  bookings: number;
  collectedCents: number;
  currency: string;
};

export type ReportCurrency = {
  currency: string;
  collectedCents: number;
  refundedCents: number;
  netCents: number;
  paidBookings: number;
  categories: ReportCategory[];
};

export type OperatorReport = {
  period: ReportPeriod;
  periodLabel: string;
  timezone: "America/New_York";
  startDate: string;
  endDate: string;
  generatedAt: string;
  collectedBasis: "Payment date, America/New_York. One successful payment per booking.";
  refundBasis: "Refund date, America/New_York. Confirmed refund rows only.";
  feeNote: string;
  currencies: ReportCurrency[];
  payments: ReportPaymentRow[];
  refunds: ReportRefundRow[];
  truncated: boolean;
};

const CATEGORY_ORDER = ["dinner", "nightlife", "yacht", "pool_party", "uncategorized"] as const;

export function categoryKey(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim().toLowerCase();
  if (value === "nightclub" || value === "nightlife") return "nightlife";
  if (value === "dinner" || value === "yacht" || value === "pool_party") return value;
  if (!value) return "uncategorized";
  return value;
}

export function categoryLabel(key: string): string {
  if (key === "nightlife") return "Nightlife";
  if (key === "dinner") return "Dinner";
  if (key === "yacht") return "Yacht";
  if (key === "pool_party") return "Pool Party";
  if (key === "uncategorized") return "Uncategorized";
  return key.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function isoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value ?? "");
  return text.slice(0, 10);
}

function isoStamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value ?? ""));
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

export function reportPeriodLabel(period: ReportPeriod, start: string, end: string): string {
  if (period === "today") return "Today";
  if (period === "week") return "This week";
  if (period === "month") return "This month";
  if (start && end && start !== end) return `${start} – ${end}`;
  return start || "Custom";
}

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export async function loadOperatorReport(input: {
  period: ReportPeriod;
  from?: string;
  to?: string;
  category?: string;
  venueId?: string;
}): Promise<OperatorReport> {
  const sql = getSql();
  const period = input.period;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(input.from ?? "") ? String(input.from) : "";
  const to = /^\d{4}-\d{2}-\d{2}$/.test(input.to ?? "") ? String(input.to) : "";
  const category = categoryKey(input.category || "");
  const categoryFilter = input.category ? category : "";
  const venueId = /^[0-9a-f-]{36}$/i.test(input.venueId ?? "") ? String(input.venueId) : "";

  const bounds = (await sql`
    SELECT to_char(start_on, 'YYYY-MM-DD') AS start_on, to_char(end_on, 'YYYY-MM-DD') AS end_on
    FROM (
      SELECT
        CASE
          WHEN ${period} = 'today' THEN (timezone('America/New_York', now()))::date
          WHEN ${period} = 'week' THEN date_trunc('week', timezone('America/New_York', now()))::date
          WHEN ${period} = 'month' THEN date_trunc('month', timezone('America/New_York', now()))::date
          WHEN ${period} = 'custom' AND ${from} <> '' THEN NULLIF(${from}, '')::date
          ELSE (timezone('America/New_York', now()))::date
        END AS start_on,
        CASE
          WHEN ${period} = 'custom' AND ${to} <> '' THEN NULLIF(${to}, '')::date
          ELSE (timezone('America/New_York', now()))::date
        END AS end_on
    ) bounds
  `) as Array<{ start_on: unknown; end_on: unknown }>;
  const startDate = isoDate(bounds[0]?.start_on);
  const endDate = isoDate(bounds[0]?.end_on);

  const feeCols = (await sql`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'stripe_fee_cents'
  `) as unknown[];

  const paymentRows = (await sql`
    WITH paid AS (
      SELECT DISTINCT ON (p.request_id)
        p.id, p.request_id, p.amount_cents, p.currency, p.status, p.created_at,
        r.status AS booking_status,
        COALESCE(e.name, r.occasion, 'Booking') AS event_name,
        COALESCE(v.name, '') AS venue_name,
        v.id AS venue_id,
        COALESCE(NULLIF(lower(e.experience_category), ''), 'uncategorized') AS category,
        COALESCE(NULLIF(pr.display_name, ''), 'Customer') AS customer_name,
        COALESCE(NULLIF(b.night_pass_code, ''), '') AS reference
      FROM payments p
      JOIN booking_requests r ON r.id = p.request_id
      LEFT JOIN events e ON e.id = r.event_id
      LEFT JOIN venues v ON v.id = e.venue_id
      LEFT JOIN profiles pr ON pr.id = r.customer_id
      LEFT JOIN bookings b ON b.request_id = r.id
      WHERE p.status IN ('paid', 'partially_refunded', 'refunded')
        AND COALESCE(p.is_test_fixture, false) = false
        AND COALESCE(r.is_test_fixture, false) = false
      ORDER BY p.request_id, p.created_at DESC
    )
    SELECT * FROM paid
    WHERE (created_at AT TIME ZONE 'America/New_York')::date BETWEEN ${startDate}::date AND ${endDate}::date
      AND (${categoryFilter} = '' OR
        (${categoryFilter} = 'nightlife' AND category IN ('nightclub', 'nightlife')) OR
        (${categoryFilter} <> 'nightlife' AND category = ${categoryFilter}))
      AND (${venueId} = '' OR venue_id::text = ${venueId})
    ORDER BY created_at DESC
    LIMIT 2001
  `) as Array<Record<string, unknown>>;

  const refundRows = (await sql`
    SELECT sr.stripe_refund_id AS id, sr.request_id, sr.amount_cents, sr.reason, sr.created_at,
           COALESCE(NULLIF(p.currency, ''), 'usd') AS currency,
           COALESCE(e.name, r.occasion, 'Booking') AS event_name,
           COALESCE(v.name, '') AS venue_name,
           v.id AS venue_id,
           COALESCE(NULLIF(lower(e.experience_category), ''), 'uncategorized') AS category,
           COALESCE(NULLIF(pr.display_name, ''), 'Customer') AS customer_name,
           COALESCE(NULLIF(b.night_pass_code, ''), '') AS reference
    FROM stripe_refunds sr
    JOIN LATERAL (
      SELECT currency, status, is_test_fixture
      FROM payments
      WHERE request_id = sr.request_id
        AND status IN ('partially_refunded', 'refunded')
      ORDER BY created_at DESC
      LIMIT 1
    ) p ON true
    JOIN booking_requests r ON r.id = sr.request_id
    LEFT JOIN events e ON e.id = r.event_id
    LEFT JOIN venues v ON v.id = e.venue_id
    LEFT JOIN profiles pr ON pr.id = r.customer_id
    LEFT JOIN bookings b ON b.request_id = r.id
    WHERE COALESCE(p.is_test_fixture, false) = false
      AND COALESCE(r.is_test_fixture, false) = false
      AND (sr.created_at AT TIME ZONE 'America/New_York')::date BETWEEN ${startDate}::date AND ${endDate}::date
      AND (${categoryFilter} = '' OR
        (${categoryFilter} = 'nightlife' AND COALESCE(NULLIF(lower(e.experience_category), ''), 'uncategorized') IN ('nightclub', 'nightlife')) OR
        (${categoryFilter} <> 'nightlife' AND COALESCE(NULLIF(lower(e.experience_category), ''), 'uncategorized') = ${categoryFilter}))
      AND (${venueId} = '' OR v.id::text = ${venueId})
    ORDER BY sr.created_at DESC
    LIMIT 2001
  `) as Array<Record<string, unknown>>;

  const truncated = paymentRows.length > 2000 || refundRows.length > 2000;
  const payments: ReportPaymentRow[] = paymentRows.slice(0, 2000).map((row) => {
    const key = categoryKey(String(row.category ?? ""));
    const reference = String(row.reference || "");
    return {
      id: String(row.id),
      requestId: String(row.request_id),
      reference: reference || `WM-${String(row.request_id).replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      customerName: String(row.customer_name || "Customer"),
      venueName: String(row.venue_name || ""),
      eventName: String(row.event_name || "Booking"),
      category: key,
      categoryLabel: categoryLabel(key),
      currency: String(row.currency || "usd").toLowerCase(),
      collectedCents: num(row.amount_cents),
      status: String(row.status || ""),
      bookingStatus: String(row.booking_status || ""),
      paidAt: isoStamp(row.created_at),
    };
  });
  const refunds: ReportRefundRow[] = refundRows.slice(0, 2000).map((row) => {
    const key = categoryKey(String(row.category ?? ""));
    const reference = String(row.reference || "");
    return {
      id: String(row.id || row.request_id),
      requestId: String(row.request_id),
      reference: reference || `WM-${String(row.request_id).replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      customerName: String(row.customer_name || "Customer"),
      venueName: String(row.venue_name || ""),
      eventName: String(row.event_name || "Booking"),
      category: key,
      categoryLabel: categoryLabel(key),
      currency: String(row.currency || "usd").toLowerCase(),
      refundedCents: num(row.amount_cents),
      reason: String(row.reason || ""),
      refundedAt: isoStamp(row.created_at),
    };
  });

  const currencies = new Set<string>([...payments.map((row) => row.currency), ...refunds.map((row) => row.currency)]);
  if (currencies.size === 0) currencies.add("usd");
  const built: ReportCurrency[] = [...currencies].sort().map((currency) => {
    const mine = payments.filter((row) => row.currency === currency);
    const mineRefunds = refunds.filter((row) => row.currency === currency);
    const collectedCents = mine.reduce((sum, row) => sum + row.collectedCents, 0);
    const refundedCents = mineRefunds.reduce((sum, row) => sum + row.refundedCents, 0);
    const keys = new Set<string>([...CATEGORY_ORDER, ...mine.map((row) => row.category)]);
    const categories = [...keys]
      .map((key) => {
        const rows = mine.filter((row) => row.category === key);
        return {
          key,
          label: categoryLabel(key),
          bookings: rows.length,
          collectedCents: rows.reduce((sum, row) => sum + row.collectedCents, 0),
          currency,
        };
      })
      .filter((row) => CATEGORY_ORDER.includes(row.key as (typeof CATEGORY_ORDER)[number]) || row.bookings > 0);
    return {
      currency,
      collectedCents,
      refundedCents,
      netCents: collectedCents - refundedCents,
      paidBookings: mine.length,
      categories,
    };
  });

  return {
    period,
    periodLabel: reportPeriodLabel(period, startDate, endDate),
    timezone: "America/New_York",
    startDate,
    endDate,
    generatedAt: new Date().toISOString(),
    collectedBasis: "Payment date, America/New_York. One successful payment per booking.",
    refundBasis: "Refund date, America/New_York. Confirmed refund rows only.",
    feeNote: feeCols.length > 0 ? "Processing fees are stored separately and are not included in these totals." : "Processing fees are not stored and are excluded.",
    currencies: built,
    payments,
    refunds,
    truncated,
  };
}

function miami(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function csvCell(value: string | number): string {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Staff export. No email, phone, or processor ids. */
export function reportToCsv(report: OperatorReport): string {
  const header = [
    "Record",
    "Miami time",
    "Booking reference",
    "Customer",
    "Venue",
    "Event",
    "Category",
    "Currency",
    "Amount",
    "Status",
  ];
  const lines = [header.join(",")];
  for (const row of report.payments) {
    lines.push(
      [
        "Payment",
        miami(row.paidAt),
        row.reference,
        row.customerName,
        row.venueName,
        row.eventName,
        row.categoryLabel,
        row.currency.toUpperCase(),
        (row.collectedCents / 100).toFixed(2),
        row.status,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  for (const row of report.refunds) {
    lines.push(
      [
        "Refund",
        miami(row.refundedAt),
        row.reference,
        row.customerName,
        row.venueName,
        row.eventName,
        row.categoryLabel,
        row.currency.toUpperCase(),
        (row.refundedCents / 100).toFixed(2),
        "refunded",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  const totals = report.currencies
    .map(
      (row) =>
        `Totals ${row.currency.toUpperCase()} collected ${(row.collectedCents / 100).toFixed(2)} refunded ${(row.refundedCents / 100).toFixed(2)} net ${(row.netCents / 100).toFixed(2)} paid bookings ${row.paidBookings}`,
    )
    .join(" | ");
  lines.push(["Note", report.periodLabel, report.timezone, totals, report.collectedBasis, report.refundBasis, report.feeNote, "", "", ""].map(csvCell).join(","));
  return lines.join("\n");
}
