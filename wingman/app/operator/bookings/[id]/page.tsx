"use client";

import { ProfileThumb } from "@/features/admin/ProfileThumb";
import { PhoneNotice, PhonePage, PhoneStatus, phoneCardClass, phoneInputClass } from "@/features/admin/phone-ui";
import { bookingStatusLabel, bookingStatusTone } from "@/lib/bookings/admin";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { safeDeskReturn } from "@/lib/events/phone-desk";
import { easternInputToIso, isoToEasternInput } from "@/lib/events/phase2";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, use, useEffect, useState } from "react";

type Booking = {
  id: string;
  status: string;
  starts_at: string;
  created_at: string;
  group_size: number;
  drink_option: string | null;
  area: string | null;
  occasion: string | null;
  special_requests: string | null;
  night_plan: Record<string, unknown> | null;
  customer_id?: string | null;
  customer_email: string;
  customer_name: string | null;
  customer_photo_url?: string | null;
  customer_phone: string | null;
  wingman_name: string | null;
  event_name: string | null;
  venue_name: string | null;
  subtotal_cents: number | null;
  customer_fee_cents: number | null;
  total_cents: number | null;
  payment_status: string | null;
  amount_cents: number | null;
  stripe_payment_intent_id: string | null;
  stripe_checkout_session_id: string | null;
  refunded_cents: number | null;
  pass_code: string | null;
  identity_status: string;
  age_verified: boolean;
  payment_received_outside?: boolean;
  photo_url?: string | null;
  event_id?: string | null;
  payment_id?: string | null;
  currency?: string | null;
  arrived_at?: string | null;
  assigned_wingman_id?: string | null;
  wingman_profile_id?: string | null;
  wingman_photo_url?: string | null;
};

type AdminAction = { action: string; reason: string | null; created_at: string; admin_email: string | null };

function dollars(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function miami(value: string | null, withTime: boolean): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric" as const, minute: "2-digit" as const } : {}),
  });
}

function paymentText(status: string | null, outside: boolean): string {
  if (status === "paid") return "Paid";
  if (status === "failed" || status === "payment_failed") return "Failed";
  if (status === "partially_refunded") return "Partially refunded";
  if (status === "refunded") return "Refunded";
  if (outside) return "Received outside Stripe";
  if (!status) return "Not collected";
  return status.replace(/_/g, " ");
}

function emailNotice(reason: string | undefined, notified?: boolean): string {
  if (reason === "sent" || notified) return "Email sent.";
  if (reason === "not_configured") return "Email is not configured. No message was sent.";
  if (reason === "duplicate") return "This notice was already sent.";
  return "No email was sent.";
}

function paymentTone(status: string | null): "green" | "amber" | "red" | "muted" {
  if (status === "paid") return "green";
  if (status === "failed" || status === "payment_failed") return "red";
  if (status === "refunded" || status === "partially_refunded") return "muted";
  if (!status) return "muted";
  return "amber";
}

function bookingTone(status: string): "green" | "amber" | "red" | "muted" {
  const tone = bookingStatusTone(status);
  if (tone === "good") return "green";
  if (tone === "bad") return "red";
  if (tone === "warn") return "amber";
  return "muted";
}

function backLabel(path: string): string {
  if (path.includes("/door")) return "Back to door list";
  if (path.includes("step=times") || path.startsWith("/admin/events")) return "Back to event";
  if (path === "/admin" || path.startsWith("/admin?")) return "Back to tonight";
  return "All bookings";
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3 py-2">
      <p className="shrink-0 text-[12px] text-white/40">{label}</p>
      <p className="min-w-0 break-words text-right text-[14px] font-medium">{value}</p>
    </div>
  );
}

export default function OperatorBookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const back = safeDeskReturn(useSearchParams().get("from")) || "/operator/bookings";
  const [booking, setBooking] = useState<Booking | null>(null);
  const [actions, setActions] = useState<AdminAction[]>([]);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [eligible, setEligible] = useState<Array<{ id: string; displayName: string }>>([]);
  const [wingmanId, setWingmanId] = useState("");
  const [editing, setEditing] = useState(false);
  const [editStart, setEditStart] = useState("");
  const [editSize, setEditSize] = useState("1");
  const [editNote, setEditNote] = useState("");
  const [editRequests, setEditRequests] = useState("");
  const [editMeeting, setEditMeeting] = useState("");
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editReason, setEditReason] = useState("");
  const [paidReason, setPaidReason] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [idNote, setIdNote] = useState("");
  const [idMessage, setIdMessage] = useState("");
  const [supportCount, setSupportCount] = useState(0);
  const [audit, setAudit] = useState<Array<{ action: string; created_at: string; actor?: string | null; from_state?: string | null; to_state?: string | null }>>([]);

  function load(quiet = false) {
    if (!quiet) setError("");
    void fetch(`/api/operator/bookings/${id}`)
      .then(async (response) => {
        const payload = (await response.json()) as {
          booking?: Booking;
          actions?: AdminAction[];
          audit?: Array<{ action: string; created_at: string; actor?: string | null; from_state?: string | null; to_state?: string | null }>;
          supportCount?: number;
          error?: string;
        };
        if (!response.ok || !payload.booking) {
          setError(payload.error ?? "Booking not found.");
          return;
        }
        setBooking(payload.booking);
        setActions(payload.actions ?? []);
        setAudit(payload.audit ?? []);
        setSupportCount(Number(payload.supportCount ?? 0));
      })
      .catch(() => setError("Booking is unavailable."));
  }

  useEffect(() => {
    load();
    void fetch(`/api/operator/bookings?eligibleFor=${encodeURIComponent(id)}`)
      .then((response) => (response.ok ? response.json() : { wingmen: [] }))
      .then((payload: { wingmen?: Array<{ id: string; displayName: string }> }) => setEligible(payload.wingmen ?? []))
      .catch(() => setEligible([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useLiveCatalog(() => load(true));

  function startEdit() {
    if (!booking) return;
    const plan = booking.night_plan as { adminNote?: string | null; meetingInstructions?: string | null } | null;
    setEditStart(isoToEasternInput(booking.starts_at));
    setEditSize(String(booking.group_size));
    setEditNote(plan?.adminNote ?? "");
    setEditRequests(booking.special_requests ?? "");
    setEditMeeting(plan?.meetingInstructions ?? "");
    setEditName(booking.customer_name ?? "");
    setEditPhone(booking.customer_phone ?? "");
    setEditReason("");
    setPaidReason("");
    setEditing(true);
  }

  async function post(action: string, extra: Record<string, unknown> = {}, prompt?: string) {
    if (reason.trim().length < 3) {
      setMessage("Add a short reason first.");
      return;
    }
    if (prompt && !window.confirm(prompt)) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/operator/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: id, action, reason: reason.trim(), ...extra }),
      });
      const payload = (await response.json()) as { error?: string; refundReminder?: string | null; notified?: boolean; notification?: string };
      if (!response.ok) {
        setMessage(payload.error ?? "Could not save that action.");
        return;
      }
      const extras = [
        payload.refundReminder,
        action === "reassign" ? emailNotice(payload.notification, payload.notified) : null,
      ]
        .filter(Boolean)
        .join(" ");
      setMessage(`Saved.${extras ? ` ${extras}` : ""}`);
      setReason("");
      load();
    } catch {
      setMessage("Could not save that action.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!booking) return;
    const body: Record<string, unknown> = { reason: editReason.trim() };
    const startIso = editStart ? easternInputToIso(editStart) : null;
    if (startIso && new Date(startIso).getTime() !== new Date(booking.starts_at).getTime()) body.startsAt = startIso;
    if (Number(editSize) !== booking.group_size) body.groupSize = Number(editSize);
    const plan = booking.night_plan as { adminNote?: string | null; meetingInstructions?: string | null } | null;
    if (editNote !== (plan?.adminNote ?? "")) body.internalNote = editNote;
    if (editMeeting !== (plan?.meetingInstructions ?? "")) body.meetingInstructions = editMeeting;
    if (editRequests !== (booking.special_requests ?? "")) body.specialRequests = editRequests;
    if (editName !== (booking.customer_name ?? "")) body.customerName = editName;
    if (editPhone !== (booking.customer_phone ?? "")) body.customerPhone = editPhone;
    if (paidReason.trim()) body.paidChangeReason = paidReason.trim();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/operator/bookings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as { error?: string; warnings?: string[]; notification?: string; notified?: boolean };
      if (!response.ok) {
        setMessage(payload.error ?? "Could not save that edit.");
        return;
      }
      const notice = payload.notification ? emailNotice(payload.notification, payload.notified) : "";
      setMessage(`Saved. ${(payload.warnings ?? []).join(" ")} ${notice}`.trim());
      setEditing(false);
      load();
    } catch {
      setMessage("Could not save that edit.");
    } finally {
      setBusy(false);
    }
  }

  async function recordId(event: FormEvent) {
    event.preventDefault();
    if (!booking) return;
    setIdMessage("");
    const response = await fetch("/api/operator/customers/verify-id", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: booking.customer_email, note: idNote }),
    });
    const payload = (await response.json()) as { error?: string };
    setIdMessage(response.ok ? "ID check recorded." : payload.error ?? "That did not save.");
    if (response.ok) setIdNote("");
  }

  const label = booking ? bookingStatusLabel(booking.status) : null;
  const stripePaid = booking?.payment_status === "paid" || booking?.payment_status === "partially_refunded";
  const adminNote = (booking?.night_plan as { adminNote?: string | null } | null)?.adminNote ?? null;
  const canRefund = Boolean(booking && stripePaid && booking.stripe_payment_intent_id);
  const place = booking ? booking.venue_name || booking.event_name || booking.occasion || "Miami" : "";

  return (
    <PhonePage>
      <div className="px-4 pt-3">
        <Link href={back} className="inline-flex min-h-11 items-center text-[16px] font-medium text-white">
          ← Back Bookings
        </Link>
      </div>
      <PhoneNotice tone="error">{error}</PhoneNotice>
      {!error && !booking ? <p className="px-4 pt-6 text-sm text-white/40">Loading booking.</p> : null}
      {booking && label ? (
        <div className="mt-2 min-w-0 space-y-3 px-4 pb-8">
          <div className="overflow-hidden rounded-[24px] border border-[#7EC8FF]/30 bg-[#0B4C86]/75">
            <div className="h-44 bg-[#123A62]">
              {booking.photo_url && !booking.photo_url.startsWith("data:") ? (
                <img src={booking.photo_url} alt="" className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div className="p-4">
              <h1 className="text-[28px] font-bold tracking-[-0.03em]">{place}</h1>
              <p className="mt-1 text-[15px] text-[#D5E8F8]">
                {miami(booking.starts_at, true)} · {booking.group_size} {booking.group_size === 1 ? "guest" : "guests"} · {dollars(booking.total_cents ?? booking.amount_cents)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <PhoneStatus tone={bookingTone(booking.status)}>{label}</PhoneStatus>
                <PhoneStatus tone={paymentTone(booking.payment_status)}>{paymentText(booking.payment_status, Boolean(booking.payment_received_outside))}</PhoneStatus>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Link href={booking.customer_id ? `/operator/users/${booking.customer_id}` : "/operator/users"} className={`flex min-h-[64px] items-center gap-3 p-3 ${phoneCardClass}`}>
              <ProfileThumb name={booking.customer_name || "Guest"} photoUrl={booking.customer_photo_url} profileId={booking.customer_id} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-[#9EC4E4]">Customer</span>
                <span className="block truncate text-[16px] font-semibold">{booking.customer_name || "Guest"}</span>
              </span>
              <span aria-hidden className="text-[#9EC4E4]">›</span>
            </Link>
            <Link href={booking.event_id ? `/admin/events/${booking.event_id}` : "/admin/events"} className={`flex min-h-[64px] items-center gap-3 p-3 ${phoneCardClass}`}>
              <span className="block h-11 w-11 overflow-hidden rounded-xl bg-[#123A62]">
                {booking.photo_url && !booking.photo_url.startsWith("data:") ? <img src={booking.photo_url} alt="" className="h-full w-full object-cover" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-[#9EC4E4]">Experience</span>
                <span className="block truncate text-[16px] font-semibold">{booking.event_name || place}</span>
              </span>
              <span aria-hidden className="text-[#9EC4E4]">›</span>
            </Link>
            <div className={`flex min-h-[64px] items-center gap-3 p-3 ${phoneCardClass}`}>
              <ProfileThumb name={booking.wingman_name || "Wingman"} photoUrl={booking.wingman_photo_url} profileId={booking.wingman_profile_id} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-[#9EC4E4]">Wingman</span>
                <span className="block truncate text-[16px] font-semibold">{booking.wingman_name || "Needs assignment"}</span>
              </span>
              <Link href={`/operator/bookings/${id}/assign?from=${encodeURIComponent(`/operator/bookings/${id}?from=${encodeURIComponent(back)}`)}`} className="inline-flex h-11 items-center rounded-full bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-4 text-[14px] font-semibold text-white">
                {booking.wingman_name ? "Change" : "Assign"}
              </Link>
            </div>
            <Link href={booking.payment_id ? `/operator/payments/${booking.payment_id}?back=${encodeURIComponent(`/operator/bookings/${id}`)}` : "/operator/payments"} className={`flex min-h-[64px] items-center gap-3 p-3 ${phoneCardClass}`}>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-[#9EC4E4]">Payment</span>
                <span className="block text-[16px] font-semibold">
                  {dollars(booking.amount_cents ?? booking.total_cents)} · {paymentText(booking.payment_status, Boolean(booking.payment_received_outside))} · View payment
                </span>
              </span>
              <span aria-hidden className="text-[#9EC4E4]">›</span>
            </Link>
            <Link href={booking.event_id ? `/admin/events/${booking.event_id}/door?date=${encodeURIComponent(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(booking.starts_at)))}` : "/operator/events"} className={`flex min-h-[64px] items-center gap-3 p-3 ${phoneCardClass}`}>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-[#9EC4E4]">Door List</span>
                <span className="block text-[16px] font-semibold">{booking.arrived_at ? "Arrived" : "Not arrived"} · Open door list</span>
              </span>
              <span aria-hidden className="text-[#9EC4E4]">›</span>
            </Link>
            <Link href={`/operator/support?request=${id}`} className={`flex min-h-[64px] items-center gap-3 p-3 ${phoneCardClass}`}>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-[#9EC4E4]">Support</span>
                <span className="block text-[16px] font-semibold">{supportCount > 0 ? "View conversations" : "No conversations yet"}</span>
              </span>
              <span aria-hidden className="text-[#9EC4E4]">›</span>
            </Link>
          </div>

          <section className={`min-w-0 p-4 ${phoneCardClass}`}>
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">Summary</h2>
            <div className="mt-3 flex items-center gap-3">
              <ProfileThumb
                name={booking.customer_name || "Guest"}
                photoUrl={booking.customer_photo_url}
                profileId={booking.customer_id}
                size={72}
              />
              <p className="min-w-0 break-words text-[20px] font-semibold">{booking.customer_name || "Guest"}</p>
            </div>
            <p className="mt-1 break-words text-[14px] text-white/75">{place}</p>
            <p className="mt-1 text-[13px] text-white/55">
              {miami(booking.starts_at, true)} · {booking.group_size} {booking.group_size === 1 ? "guest" : "guests"} · {dollars(booking.total_cents)}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <PhoneStatus tone={bookingTone(booking.status)}>Booking: {label}</PhoneStatus>
              <PhoneStatus tone={paymentTone(booking.payment_status)}>
                Payment: {paymentText(booking.payment_status, Boolean(booking.payment_received_outside))}
              </PhoneStatus>
            </div>
            <div className="mt-2 divide-y divide-white/5">
              <Line label="Booking" value={booking.pass_code ?? booking.id.slice(0, 8).toUpperCase()} />
              <Line label="Created" value={miami(booking.created_at, true)} />
              {booking.event_name && booking.venue_name ? <Line label="Event" value={booking.event_name} /> : null}
              {booking.drink_option ? <Line label="Option" value={booking.drink_option} /> : null}
            </div>
            <button type="button" onClick={startEdit} className="mt-3 inline-flex h-11 items-center text-[14px] font-semibold text-[#8FD0FF]">
              Edit booking
            </button>
            <p className="mt-1 text-[12px] text-white/40">Edits do not change the price of a confirmed booking.</p>
          </section>

          {editing ? (
            <form onSubmit={(event) => void saveEdit(event)} className={`min-w-0 p-4 ${phoneCardClass}`}>
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#8FD0FF]">Edit booking</h2>
              <p className="mt-1 text-[12px] leading-5 text-white/45">This does not change the charged amount.</p>
              <div className="mt-3 grid min-w-0 grid-cols-1 gap-3">
                <label className="block min-w-0 text-[12px] text-white/60">
                  Start (Miami time)
                  <input type="datetime-local" value={editStart} onChange={(event) => setEditStart(event.target.value)} className={`${phoneInputClass} mt-1 max-w-full min-w-0`} />
                </label>
                <label className="block text-[12px] text-white/60">
                  Guests
                  <select value={editSize} onChange={(event) => setEditSize(event.target.value)} className={`${phoneInputClass} mt-1`}>
                    <option value="1">1</option>
                    <option value="2">2</option>
                  </select>
                </label>
                <label className="block text-[12px] text-white/60">
                  Internal note
                  <textarea value={editNote} onChange={(event) => setEditNote(event.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-white/10 bg-[#082E58] px-3 py-2 text-[16px] text-white outline-none" />
                </label>
                <label className="block text-[12px] text-white/60">
                  Meeting instructions
                  <textarea value={editMeeting} onChange={(event) => setEditMeeting(event.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-white/10 bg-[#082E58] px-3 py-2 text-[16px] text-white outline-none" />
                </label>
                <p className="-mt-1 text-[12px] text-white/40">Customers see this on the booking. Clearing it restores the instructions saved at purchase.</p>
                <label className="block text-[12px] text-white/60">
                  Customer-visible requests
                  <textarea value={editRequests} onChange={(event) => setEditRequests(event.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-white/10 bg-[#082E58] px-3 py-2 text-[16px] text-white outline-none" />
                </label>
                <label className="block text-[12px] text-white/60">
                  Customer name
                  <input value={editName} onChange={(event) => setEditName(event.target.value)} className={`${phoneInputClass} mt-1`} />
                </label>
                <label className="block text-[12px] text-white/60">
                  Customer phone
                  <input value={editPhone} onChange={(event) => setEditPhone(event.target.value)} className={`${phoneInputClass} mt-1`} />
                </label>
                {stripePaid ? (
                  <label className="block text-[12px] text-amber-200">
                    Paid-change reason
                    <input value={paidReason} onChange={(event) => setPaidReason(event.target.value)} className={`${phoneInputClass} mt-1`} />
                  </label>
                ) : null}
                <label className="block text-[12px] text-white/60">
                  Reason for this edit
                  <input value={editReason} onChange={(event) => setEditReason(event.target.value)} required minLength={3} className={`${phoneInputClass} mt-1`} />
                </label>
              </div>
              <div className="mt-3 flex flex-col gap-2">
                <button type="submit" disabled={busy} className="h-11 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[14px] font-semibold text-white disabled:opacity-40">
                  Save edit
                </button>
                <button type="button" onClick={() => setEditing(false)} className="h-11 rounded-xl border border-white/15 text-[14px] text-white/70">
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          <section className={`min-w-0 p-4 ${phoneCardClass}`}>
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">Customer</h2>
            <div className="mt-2 divide-y divide-white/5">
              <Line label="Name" value={booking.customer_name || "—"} />
              <Line label="Email" value={booking.customer_email} />
              <Line label="Phone" value={booking.customer_phone || "—"} />
              <Line
                label="ID check"
                value={booking.identity_status === "verified" && booking.age_verified ? "Verified 21+" : "Pending — check photo ID in person"}
              />
              {booking.special_requests ? <Line label="Notes" value={booking.special_requests} /> : null}
            </div>
            <form onSubmit={(event) => void recordId(event)} className="mt-3">
              <label className="block text-[12px] text-white/45">
                ID check note
                <input value={idNote} onChange={(event) => setIdNote(event.target.value)} placeholder="Where and when the ID was checked" className={`${phoneInputClass} mt-1`} />
              </label>
              {idMessage ? <p className="mt-2 text-[13px] text-[#8cc8ff]">{idMessage}</p> : null}
              <button type="submit" className="mt-2 h-11 w-full rounded-xl border border-white/15 text-[14px] font-semibold text-white">
                Record ID check
              </button>
            </form>
          </section>

          <section className={`min-w-0 p-4 ${phoneCardClass}`}>
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">Payment</h2>
            <div className="mt-2 divide-y divide-white/5">
              <Line label="Subtotal" value={dollars(booking.subtotal_cents)} />
              <Line label="Fees" value={dollars(booking.customer_fee_cents)} />
              <Line label="Total" value={dollars(booking.total_cents)} />
              <Line label="Status" value={paymentText(booking.payment_status, Boolean(booking.payment_received_outside))} />
              <Line label="Processor" value={booking.stripe_payment_intent_id || booking.stripe_checkout_session_id || "—"} />
              {booking.refunded_cents ? <Line label="Refunded" value={dollars(booking.refunded_cents)} /> : null}
            </div>
            <label className="mt-3 block text-[12px] text-white/45">
              Reason
              <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason (required)" className={`${phoneInputClass} mt-1`} />
            </label>
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                disabled={busy || !canRefund}
                onClick={() =>
                  void post(
                    "refund_full",
                    {},
                    `Issue a full refund for ${booking.customer_name || "Guest"} (${dollars(booking.total_cents)})? This cannot be undone from Admin.`,
                  )
                }
                className="h-11 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[14px] font-semibold text-white disabled:opacity-40"
              >
                Full refund
              </button>
              <label className="block text-[12px] text-white/45">
                Partial amount (dollars)
                <input value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} inputMode="decimal" className={`${phoneInputClass} mt-1`} />
              </label>
              <button
                type="button"
                disabled={busy || !canRefund || !refundAmount}
                onClick={() =>
                  void post(
                    "refund_partial",
                    { amountCents: Math.round(Number(refundAmount) * 100) },
                    `Issue a partial refund of $${refundAmount || "0"} for ${booking.customer_name || "Guest"}? This cannot be undone from Admin.`,
                  )
                }
                className="h-11 rounded-xl border border-white/15 text-[14px] font-semibold text-white disabled:opacity-40"
              >
                Partial refund
              </button>
              <button
                type="button"
                disabled={busy || !canRefund}
                onClick={() => void post("refund_age_policy", {}, "Underage guest denied entry: refund 50% through Stripe?")}
                className="h-11 rounded-xl border border-amber-300/40 text-[14px] font-medium text-amber-200 disabled:opacity-40"
              >
                Refund age policy (50%)
              </button>
            </div>
            {stripePaid ? (
              <p className="mt-2 text-[12px] leading-4 text-amber-200/80">Canceling a paid booking does not refund it. Use a refund action for the charge.</p>
            ) : null}
          </section>

          <section className={`min-w-0 p-4 ${phoneCardClass}`}>
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">Wingman</h2>
            <p className={`mt-2 text-[15px] font-medium ${booking.wingman_name ? "text-[#8cc8ff]" : "text-amber-200"}`}>
              {booking.wingman_name || "Wingman needed"}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <select value={wingmanId} onChange={(event) => setWingmanId(event.target.value)} className={phoneInputClass} aria-label="Wingman">
                <option value="">{eligible.length ? "Choose an approved Wingman" : "No approved Wingman is available for this time"}</option>
                {eligible.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.displayName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !wingmanId}
                onClick={() => void post("reassign", { wingmanId })}
                className="h-11 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[14px] font-semibold text-white disabled:opacity-40"
              >
                {booking.wingman_name ? "Reassign Wingman" : "Assign Wingman"}
              </button>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void post("confirm", {}, "Mark this booking confirmed?")}
                className="h-11 rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[14px] font-semibold text-white disabled:opacity-40"
              >
                Confirm
              </button>
              <button type="button" disabled={busy} onClick={() => void post("complete", {}, "Mark this booking completed?")} className="h-11 rounded-xl border border-white/15 text-[14px] font-medium disabled:opacity-40">
                Complete
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void post(
                    "cancel",
                    {},
                    stripePaid
                      ? "This booking is paid. Canceling does not refund the customer. Cancel anyway?"
                      : "Cancel this booking?",
                  )
                }
                className="h-11 rounded-xl border border-[#3EC6FF]/40 text-[14px] font-medium text-[#F3B4C4] disabled:opacity-40"
              >
                Cancel booking
              </button>
            </div>
          </section>

          <section className={`min-w-0 p-4 ${phoneCardClass}`}>
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">Activity</h2>
            {adminNote ? <p className="mt-2 break-words text-[13px] text-white/70">Note: {adminNote}</p> : null}
            {actions.length === 0 && audit.length === 0 && !adminNote ? <p className="mt-2 text-[13px] text-white/40">No activity yet.</p> : null}
            <ul className="mt-2 space-y-2">
              {actions.map((entry, index) => (
                <li key={`${entry.created_at}-${index}`} className="break-words text-[13px] leading-5 text-white/60">
                  <span className="font-medium text-white">{entry.action.replace(/_/g, " ")}</span>
                  {" · "}
                  {miami(entry.created_at, true)}
                  {entry.admin_email ? ` · ${entry.admin_email}` : ""}
                  {entry.reason ? <span className="block text-white/45">{entry.reason}</span> : null}
                </li>
              ))}
              {audit.map((entry, index) => (
                <li key={`audit-${entry.created_at}-${index}`} className="break-words text-[13px] leading-5 text-white/60">
                  <span className="font-medium text-white">{entry.action.replace(/_/g, " ")}</span>
                  {" · "}
                  {miami(entry.created_at, true)}
                  {entry.actor ? ` · ${entry.actor}` : ""}
                  {entry.from_state || entry.to_state ? <span className="block text-white/45">{[entry.from_state, entry.to_state].filter(Boolean).join(" → ")}</span> : null}
                </li>
              ))}
            </ul>
          </section>

          <PhoneNotice>{message}</PhoneNotice>
        </div>
      ) : null}
    </PhonePage>
  );
}
