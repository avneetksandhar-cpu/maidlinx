import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/server";
import { toProductRole } from "@/lib/auth/types";
import { getSql } from "@/lib/db";
import { passTokenMatches } from "@/lib/pass/token";

export const runtime = "nodejs";

const STAFF = new Set(["wingman", "operator", "admin"]);

async function loadPass(code: string) {
  const sql = getSql();
  const rows = (await sql`
    SELECT b.id, b.status, r.area, r.booking_kind, r.group_size, r.occasion,
           o.status AS order_status,
           w.display_name AS wingman_name,
           EXISTS (
             SELECT 1 FROM identity_verifications iv
             WHERE iv.user_id = b.customer_id
               AND iv.identity_status = 'verified'
               AND iv.age_verified = true
               AND iv.user_type = 'customer'
           ) AS customer_verified
    FROM bookings b
    JOIN booking_requests r ON r.id = b.request_id
    LEFT JOIN orders o ON o.id = r.order_id
    LEFT JOIN wingmen w ON w.id = b.wingman_id
    WHERE b.night_pass_code = ${code}
    LIMIT 1
  `) as Array<Record<string, unknown>>;
  return rows[0] ?? null;
}

function view(row: Record<string, unknown>, canCheckIn: boolean) {
  const vip = row.booking_kind === "vip_table";
  return {
    venue: String(row.area || row.occasion || "Miami"),
    type: vip ? "VIP TABLE" : "WINGMAN",
    detail: vip ? `${Number(row.group_size ?? 0)} guests` : row.wingman_name ? String(row.wingman_name) : "Finding your Wingman",
    status: String(row.status || "").toLowerCase() === "confirmed" || row.order_status === "paid" ? "CONFIRMED" : String(row.status || "PENDING").toUpperCase(),
    customer: row.customer_verified ? "Verified" : "Not verified",
    payment: row.order_status === "paid" ? "Paid" : "Not paid",
    canCheckIn,
  };
}

export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!passTokenMatches(decodeURIComponent(code), token)) return jsonError("Pass not found.", 404);
  try {
    const row = await loadPass(decodeURIComponent(code));
    if (!row) return jsonError("Pass not found.", 404);
    const user = await getCurrentUser();
    const role = user ? (user.productRole ?? toProductRole(user.role)) : null;
    return NextResponse.json(view(row, Boolean(role && STAFF.has(role))));
  } catch {
    return jsonError("Pass is unavailable right now.", 503);
  }
}

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const pass = decodeURIComponent(code);
  if (!passTokenMatches(pass, token)) return jsonError("Pass not found.", 404);
  const user = await getCurrentUser();
  const role = user ? (user.productRole ?? toProductRole(user.role)) : null;
  if (!user || !role || !STAFF.has(role)) return jsonError("Only a Wingman or operator can check a guest in.", 403);
  try {
    const row = await loadPass(pass);
    if (!row) return jsonError("Pass not found.", 404);
    const sql = getSql();
    await sql`
      INSERT INTO booking_checkins (booking_id, kind, recorded_by)
      VALUES (${String(row.id)}::uuid, 'check_in', ${user.id}::uuid)
    `;
    return NextResponse.json({ ok: true });
  } catch {
    return jsonError("Could not check this guest in.", 400);
  }
}
