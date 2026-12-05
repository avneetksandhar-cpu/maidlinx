"use client";

import { AddBookingModal } from "@/components/operator/AddBookingModal";
import { MobileUpcomingEvents } from "@/features/admin/MobileUpcomingEvents";
import type { AdminHome } from "@/lib/admin/types";
import {
  ARCHIVE_VENUE_CONFIRM,
  normalizePlaceCategories,
  VENUE_PLACE_CATEGORIES,
  VENUE_PLACE_CATEGORY_LABEL,
  type VenuePlaceCategory,
} from "@/lib/admin/venue-categories";
import { cn } from "@/lib/utils";
import {
  CalendarDays,
  MapPin,
  Pause,
  Pencil,
  Play,
  Plus,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";

type Modal =
  | { kind: "venue-add" }
  | ({ kind: "venue-edit" } & AdminHome["venues"][number])
  | { kind: "event-add" }
  | { kind: "event-edit"; id: string; name: string }
  | { kind: "user-add" }
  | { kind: "user-edit"; id: string; name: string; email: string }
  | { kind: "confirm"; title: string; body: string; requireReason?: boolean; run: (reason: string) => Promise<void> }
  | null;

function Pill({ tone, children }: { tone: "green" | "amber" | "red" | "blue"; children: React.ReactNode }) {
  const styles = {
    green: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/20",
    amber: "bg-amber-500/15 text-amber-300 ring-amber-400/20",
    red: "bg-rose-500/15 text-rose-300 ring-rose-400/20",
    blue: "bg-sky-500/15 text-sky-300 ring-sky-400/20",
  } as const;
  return <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset", styles[tone])}>{children}</span>;
}

function GlassPanel({
  children,
  accent = "blue",
  className,
}: {
  children: React.ReactNode;
  accent?: "blue" | "pink";
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[18px] border bg-[linear-gradient(180deg,rgba(14,20,34,0.92),rgba(10,14,24,0.88))] p-4 backdrop-blur-xl",
        accent === "blue"
          ? "border-[#0088FF]/35 shadow-[0_0_0_1px_rgba(0,136,255,0.08),0_0_34px_rgba(0,136,255,0.14)]"
          : "border-[#FF2D78]/35 shadow-[0_0_0_1px_rgba(255,45,120,0.08),0_0_34px_rgba(255,45,120,0.14)]",
        className,
      )}
    >
      {children}
    </section>
  );
}

function ActionBtn({
  label,
  tone = "muted",
  onClick,
  disabled,
  icon,
}: {
  label: string;
  tone?: "muted" | "pink" | "blue" | "danger";
  onClick: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium disabled:opacity-50",
        tone === "muted" && "border border-white/15 bg-white/[0.04] text-white/85 hover:bg-white/10",
        tone === "pink" && "bg-[#FF2D78] text-white shadow-[0_0_14px_rgba(255,45,120,0.35)] hover:bg-[#ff4a8d]",
        tone === "blue" && "bg-[#0088FF] text-white shadow-[0_0_14px_rgba(0,136,255,0.35)] hover:bg-[#1a95ff]",
        tone === "danger" &&
          "border border-[#FF2D78]/55 bg-[#FF2D78]/15 text-[#FF8FBC] shadow-[0_0_12px_rgba(255,45,120,0.2)] hover:bg-[#FF2D78]/25",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

export function AdminOverview() {
  const [data, setData] = useState<AdminHome | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [addingBooking, setAddingBooking] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/operator/admin-home");
      if (!response.ok) {
        throw new Error(response.status === 401 || response.status === 403 ? "Sign in as a Wingman admin to view this desk." : "The dashboard could not load.");
      }
      setData((await response.json()) as AdminHome);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The dashboard could not load.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(label: string, work: () => Promise<Response>) {
    setBusy(true);
    setMessage("");
    try {
      const response = await work();
      const payload = (await response.json().catch(() => ({}))) as { error?: string; ok?: boolean };
      if (!response.ok) {
        setMessage(payload.error ?? `${label} failed.`);
        return false;
      }
      setMessage(`${label} saved.`);
      setModal(null);
      await load();
      return true;
    } catch {
      setMessage(`${label} failed. Try again.`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function confirmBooking(id: string) {
    await run("Booking confirm", () =>
      fetch("/api/operator/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", requestId: id, reason: "Confirmed from admin dashboard" }),
      }),
    );
  }

  async function setVenueActive(id: string, active: boolean) {
    await run(active ? "Venue activate" : "Venue deactivate", () =>
      fetch("/api/operator/directory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_active", id, active }),
      }),
    );
  }

  async function archiveVenue(id: string, name: string) {
    setModal({
      kind: "confirm",
      title: `Archive ${name}?`,
      body: ARCHIVE_VENUE_CONFIRM,
      run: async () => {
        await run("Venue archive", () =>
          fetch("/api/operator/directory", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "archive", id }),
          }),
        );
      },
    });
  }

  async function deleteEvent(id: string, name: string) {
    setModal({
      kind: "confirm",
      title: `Archive ${name}?`,
      body: "This archives the event from Discover. Booking records stay intact.",
      run: async () => {
        await run("Event archive", () =>
          fetch("/api/operator/events", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "archive", eventId: id }),
          }),
        );
      },
    });
  }

  async function suspendUser(id: string, name: string, next: "suspend" | "unsuspend") {
    setModal({
      kind: "confirm",
      title: next === "suspend" ? `Suspend ${name}?` : `Reactivate ${name}?`,
      body: next === "suspend" ? "They will be blocked from signing in until reactivated." : "They will return to unverified member status.",
      requireReason: true,
      run: async (reason) => {
        await run(next === "suspend" ? "User suspend" : "User reactivate", () =>
          fetch("/api/operator/users", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: next, userId: id, reason }),
          }),
        );
      },
    });
  }

  // Screenshot source of truth: exactly four glowing KPI cards (real Neon counts).
  const heroCards = data
    ? [
        { label: "Total Venues", value: data.counts.totalVenues, icon: MapPin, glow: "blue" as const, href: "/operator/directory" },
        { label: "Upcoming Events", value: data.counts.upcomingEvents, icon: CalendarDays, glow: "pink" as const, href: "/operator/events" },
        {
          label: "Pending Bookings",
          value: data.counts.pendingBookings,
          icon: Ticket,
          glow: "blue" as const,
          href: "/operator/bookings?status=pending_requests",
        },
        { label: "Active Users", value: data.counts.activeUsers, icon: Users, glow: "pink" as const, href: "/operator/users" },
      ]
    : [];

  // PDF §1 extras stay reachable without breaking the 4-card hero layout.
  const extraMetrics = data
    ? [
        { label: "Total Bookings", value: data.counts.totalBookings.toLocaleString("en-US"), href: "/operator/bookings" },
        { label: "Upcoming Bookings", value: data.counts.upcomingBookings.toLocaleString("en-US"), href: "/operator/bookings" },
        {
          label: "Customer Payments",
          value: `$${Math.round(data.counts.totalCustomerPaymentsCents / 100).toLocaleString("en-US")}`,
          href: "/operator/payments",
        },
        {
          label: "Platform Revenue",
          value: `$${Math.round(data.counts.platformRevenueCents / 100).toLocaleString("en-US")}`,
          href: "/operator/payments",
        },
        { label: "Pending Refunds", value: data.counts.pendingRefunds.toLocaleString("en-US"), href: "/operator/payments" },
        { label: "Pending Verifications", value: data.counts.pendingVerifications.toLocaleString("en-US"), href: "/operator/users" },
      ]
    : [];

  return (
    <div className="space-y-5 px-4 py-5 lg:px-6">
      {error ? <p className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-100">{error}</p> : null}
      {message ? <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/75">{message}</p> : null}

      {/* Phone only. Desktop keeps the PDF order: statistics, then the management panels. */}
      <MobileUpcomingEvents />

      <div className="hidden space-y-5 lg:block">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(data ? heroCards : [0, 1, 2, 3]).map((card, index) => {
          const body =
            typeof card === "number" ? (
              <div className="h-[88px] animate-pulse rounded-lg bg-white/5" />
            ) : (
              <>
                <card.icon
                  className={cn("h-5 w-5", card.glow === "blue" ? "text-[#0088FF] drop-shadow-[0_0_8px_rgba(0,136,255,0.65)]" : "text-[#FF2D78] drop-shadow-[0_0_8px_rgba(255,45,120,0.65)]")}
                  aria-hidden
                />
                <p className="mt-4 text-[32px] font-semibold leading-none tracking-tight text-white">{card.value.toLocaleString("en-US")}</p>
                <p className="mt-2 text-[13px] text-white/50">{card.label}</p>
              </>
            );
          const className = cn(
            "rounded-[18px] border bg-[linear-gradient(180deg,rgba(16,24,40,0.92),rgba(10,14,24,0.88))] p-5 backdrop-blur-xl",
            typeof card !== "number" && card.glow === "blue"
              ? "border-[#0088FF]/45 shadow-[0_0_0_1px_rgba(0,136,255,0.12),0_0_32px_rgba(0,136,255,0.22)]"
              : "border-[#FF2D78]/45 shadow-[0_0_0_1px_rgba(255,45,120,0.12),0_0_32px_rgba(255,45,120,0.22)]",
            typeof card !== "number" ? "transition hover:brightness-110" : null,
          );
          if (typeof card !== "number") {
            return (
              <Link key={card.label} href={card.href} className={className}>
                {body}
              </Link>
            );
          }
          return (
            <article key={index} className={className}>
              {body}
            </article>
          );
        })}
      </div>

      {extraMetrics.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {extraMetrics.map((metric) => (
            <Link
              key={metric.label}
              href={metric.href}
              className="inline-flex h-8 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 text-[11px] text-white/55 hover:border-white/20 hover:text-white/80"
            >
              <span>{metric.label}</span>
              <span className="font-semibold text-white/85">{metric.value}</span>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <GlassPanel accent="blue">
          <PanelHeader
            icon={MapPin}
            accent="blue"
            title="Venues Management"
            subtitle="Add, edit, deactivate, or archive venues."
            actionLabel="+ Add Venue"
            onAction={() => setModal({ kind: "venue-add" })}
          />
          <AdminTable
            headers={["Venue Name", "Location", "Status", "Actions"]}
            empty={!data || data.venues.length === 0 ? "No venues yet." : null}
            rows={(data?.venues ?? []).map((row) => [
              <span key={`${row.id}-n`} className="flex items-center gap-2 font-medium text-white">
                <CardPhoto src={row.photoUrl || row.heroPhotoUrl} />
                <span className="min-w-0 truncate">{row.name}</span>
              </span>,
              <span key={`${row.id}-l`} className="text-white/70">
                {row.location}
              </span>,
              <Pill key={`${row.id}-s`} tone={row.active ? "green" : "red"}>
                {row.status}
              </Pill>,
              <span key={`${row.id}-a`} className="flex flex-wrap gap-1.5">
                <ActionBtn label="Edit" tone="muted" onClick={() => setModal({ kind: "venue-edit", ...row })} />
                <ActionBtn label="Delete" tone="danger" onClick={() => void archiveVenue(row.id, row.name)} />
              </span>,
            ])}
          />
          <Link href="/operator/directory" className="mt-3 inline-block text-[12px] text-[#0088FF] hover:underline">
            Open full venue directory →
          </Link>
        </GlassPanel>

        <GlassPanel accent="pink" className="max-md:hidden">
          <PanelHeader
            icon={CalendarDays}
            accent="pink"
            title="Events Management"
            subtitle="Add, edit or delete events."
            actionLabel="+ Add Event"
            actionTone="pink"
            onAction={() => setModal({ kind: "event-add" })}
          />
          <AdminTable
            headers={["Event Name", "Venue", "Date & Time", "Status", "Actions"]}
            empty={!data || data.events.length === 0 ? "No events yet." : null}
            rows={(data?.events ?? []).map((row) => [
              <span key={`${row.id}-n`} className="flex items-center gap-2 font-medium text-white">
                <CardPhoto src={row.photoUrl} />
                <span className="min-w-0 truncate">{row.name}</span>
              </span>,
              row.venue,
              row.when,
              <Pill key={`${row.id}-s`} tone={row.status === "Published" ? "green" : row.status === "Draft" ? "amber" : "red"}>
                {row.status}
              </Pill>,
              <span key={`${row.id}-a`} className="flex flex-wrap gap-1.5">
                <ActionBtn label="Edit" tone="muted" onClick={() => setModal({ kind: "event-edit", id: row.id, name: row.name })} />
                <ActionBtn label="Delete" tone="danger" onClick={() => void deleteEvent(row.id, row.name)} />
              </span>,
            ])}
          />
          <Link href="/operator/events" className="mt-3 inline-block text-[12px] text-[#FF2D78] hover:underline">
            Open full event ops →
          </Link>
        </GlassPanel>

        <GlassPanel accent="pink">
          <PanelHeader
            icon={Ticket}
            accent="pink"
            title="Bookings Management"
            subtitle="View, confirm, edit or cancel bookings."
            actionLabel="+ Add Booking"
            actionTone="pink"
            onAction={() => setAddingBooking(true)}
          />
          <AdminTable
            headers={["Booking ID", "User", "Event / Venue", "Date & Time", "Status", "Actions"]}
            empty={!data || data.bookings.length === 0 ? "No bookings yet." : null}
            rows={(data?.bookings ?? []).map((row) => [
              <span key={`${row.id}-id`} className="font-mono text-[11px] text-white/80">
                {row.shortId}
              </span>,
              row.user,
              row.eventVenue,
              row.when,
              <Pill key={`${row.id}-st`} tone={row.status === "Pending" ? "amber" : row.status === "Cancelled" ? "red" : "green"}>
                {row.status}
              </Pill>,
              <span key={`${row.id}-a`} className="flex flex-wrap items-center gap-1.5">
                {row.confirmable ? (
                  <ActionBtn label="Confirm Booking" tone="blue" onClick={() => void confirmBooking(row.id)} disabled={busy} />
                ) : (
                  <Link href={`/operator/bookings/${row.id}`} className="text-[11px] text-[#0088FF] hover:underline">
                    Details
                  </Link>
                )}
              </span>,
            ])}
            highlight={(index) => Boolean(data?.bookings[index]?.highlight || data?.bookings[index]?.status === "Pending")}
          />
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
            <Link href="/operator/bookings?status=pending_requests" className="text-[#FF2D78] hover:underline">
              View pending →
            </Link>
            <Link href="/operator/bookings?status=wingman_assigned" className="text-[#0088FF] hover:underline">
              Confirm assigned →
            </Link>
            <Link href="/operator/bookings" className="text-white/45 hover:text-white/70 hover:underline">
              Full bookings desk →
            </Link>
          </div>
        </GlassPanel>

        <GlassPanel accent="blue">
          <PanelHeader
            icon={Users}
            accent="blue"
            title="Users Management"
            subtitle="Add, edit, suspend or delete users."
            actionLabel="+ Add User"
            onAction={() => setModal({ kind: "user-add" })}
          />
          <AdminTable
            headers={["User", "Email", "Status", "Actions"]}
            empty={!data || data.users.length === 0 ? "No members yet." : null}
            rows={(data?.users ?? []).map((row) => [
              <span key={`${row.id}-n`} className="font-medium text-white">
                {row.name}
              </span>,
              <span key={`${row.id}-e`} className="text-white/70">
                {row.email}
              </span>,
              <Pill key={`${row.id}-s`} tone={row.status === "Active" ? "green" : "red"}>
                {row.status}
              </Pill>,
              <span key={`${row.id}-a`} className="flex flex-wrap gap-1.5">
                <ActionBtn label="Edit" tone="muted" onClick={() => setModal({ kind: "user-edit", id: row.id, name: row.name, email: row.email })} />
                <ActionBtn
                  label={row.status === "Suspended" ? "Activate" : "Suspend"}
                  tone="muted"
                  icon={
                    row.status === "Suspended" ? (
                      <Play className="h-3 w-3 text-[#0088FF]" aria-hidden />
                    ) : (
                      <Pause className="h-3 w-3 text-white/55" aria-hidden />
                    )
                  }
                  onClick={() => void suspendUser(row.id, row.name, row.status === "Suspended" ? "unsuspend" : "suspend")}
                />
                <ActionBtn
                  label="Delete"
                  tone="danger"
                  onClick={() =>
                    setModal({
                      kind: "confirm",
                      title: `Suspend ${row.name}?`,
                      body: "Hard deletes are blocked. This suspends the member account while preserving booking history.",
                      requireReason: true,
                      run: async (reason) => {
                        await run("User suspend", () =>
                          fetch("/api/operator/users", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "delete", userId: row.id, reason }),
                          }),
                        );
                      },
                    })
                  }
                />
              </span>,
            ])}
          />
          <Link href="/operator/users" className="mt-3 inline-block text-[12px] text-[#0088FF] hover:underline">
            Open full users desk →
          </Link>
        </GlassPanel>
      </div>

      {/* Additive ops strip — below approved 4 KPI + 2×2 panels; does not rearrange the hero. */}
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <GlassPanel accent="pink">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-white">Today’s activity</h2>
              <p className="text-[12px] text-white/45">Urgent operator tasks from Neon — not sample data.</p>
            </div>
            <Link href="/operator/ops" className="text-[12px] text-[#FF2D78] hover:underline">
              Open live ops →
            </Link>
          </div>
          {(data?.notifications ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-6 text-center text-[13px] text-white/45">
              No open system events right now.
            </p>
          ) : (
            <ul className="space-y-2">
              {(data?.notifications ?? []).slice(0, 6).map((note) => (
                <li key={note.id}>
                  <Link
                    href={note.href}
                    className="flex items-start justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5 hover:bg-white/[0.06]"
                  >
                    <span>
                      <span className="block text-[13px] text-white">{note.label}</span>
                      <span className="block text-[11px] text-white/40">{note.detail}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-[#0088FF]">View</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>
        <GlassPanel accent="blue">
          <h2 className="text-[15px] font-semibold text-white">Quick actions</h2>
          <p className="mt-1 text-[12px] text-white/45">Wired to real admin modals and routes.</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <ActionBtn label="Add Event" tone="blue" onClick={() => setModal({ kind: "event-add" })} />
            <ActionBtn label="Add Venue" tone="pink" onClick={() => setModal({ kind: "venue-add" })} />
            <Link
              href="/operator/bookings"
              className="inline-flex h-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] px-2.5 text-[11px] font-medium text-white/85 hover:bg-white/10"
            >
              View Bookings
            </Link>
            <Link
              href="/operator/event-sync"
              className="inline-flex h-8 items-center justify-center rounded-lg border border-[#0088FF]/40 bg-[#0088FF]/15 px-2.5 text-[11px] font-medium text-white hover:bg-[#0088FF]/25"
            >
              Run Event Sync
            </Link>
          </div>
        </GlassPanel>
      </div>
      </div>

      {modal ? (
        <ModalFrame onClose={() => (busy ? undefined : setModal(null))}>
          {modal.kind === "confirm" ? (
            <ConfirmForm
              title={modal.title}
              body={modal.body}
              busy={busy}
              onCancel={() => setModal(null)}
              requireReason={modal.requireReason}
              onConfirm={(reason) => void modal.run(reason)}
            />
          ) : null}
          {modal.kind === "venue-add" || modal.kind === "venue-edit" ? (
            <VenueForm
              initial={modal.kind === "venue-edit" ? modal : null}
              busy={busy}
              onCancel={() => setModal(null)}
              onSubmit={async (values) => {
                await run(modal.kind === "venue-add" ? "Venue create" : "Venue update", async () => {
                  const response = await fetch("/api/operator/directory", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      id: modal.kind === "venue-edit" ? modal.id : undefined,
                      name: values.name,
                      neighborhood: values.location,
                      active: values.active,
                      address: values.address,
                      officialUrl: values.website,
                      instagram: values.instagram,
                      description: values.description,
                      contactName: values.contactName,
                      phone: values.phone,
                      businessEmail: values.businessEmail,
                      placeCategories: values.placeCategories,
                      // New venues join the directory list; edits keep the stored priority.
                      ...(modal.kind === "venue-add" ? { priority: true } : {}),
                    }),
                  });
                  const payload = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
                  if (!response.ok) {
                    return new Response(JSON.stringify(payload), { status: response.status, headers: { "Content-Type": "application/json" } });
                  }
                  const id = payload.id || (modal.kind === "venue-edit" ? modal.id : "");
                  if (values.photo && id) {
                    const photoType = values.photo.type.toLowerCase();
                    const photoName = values.photo.name.toLowerCase();
                    const heic = photoType.includes("heic") || photoType.includes("heif") || photoName.endsWith(".heic") || photoName.endsWith(".heif");
                    const raster = photoType === "" || photoType === "image/jpeg" || photoType === "image/png" || photoType === "image/webp";
                    if (values.photo.size > 20 * 1024 * 1024 || (!heic && !raster)) {
                      return new Response(JSON.stringify({ error: "Use a JPEG, PNG, WebP, or iPhone HEIC photo under 20 MB." }), {
                        status: 400,
                        headers: { "Content-Type": "application/json" },
                      });
                    }
                    const body = new FormData();
                    body.set("id", id);
                    body.set("kind", "hero");
                    body.set("photo", values.photo);
                    body.set("uploadSeq", String(Date.now()));
                    const uploaded = await fetch("/api/operator/directory", { method: "POST", body });
                    const uploadedPayload = (await uploaded.json().catch(() => ({}))) as { error?: string };
                    if (!uploaded.ok) {
                      return new Response(JSON.stringify({ error: uploadedPayload.error ?? "The venue saved, but the image did not upload." }), {
                        status: uploaded.status,
                        headers: { "Content-Type": "application/json" },
                      });
                    }
                  }
                  return new Response(JSON.stringify({ ok: true, id }), { status: 200, headers: { "Content-Type": "application/json" } });
                });
              }}
            />
          ) : null}
          {modal.kind === "event-add" ? (
            <EventCreateForm
              busy={busy}
              onCancel={() => setModal(null)}
              onSubmit={async (values) => {
                await run("Event create", () =>
                  fetch("/api/operator/actions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "create_event",
                      name: values.name,
                      venueName: values.venueName,
                      localDate: values.localDate,
                      localTimeText: values.localTimeText,
                      officialSourceUrl: values.officialSourceUrl,
                      category: values.category,
                      experienceCategory: values.category,
                      area: values.area,
                      capacity: values.capacity || undefined,
                      priceType: values.priceType || undefined,
                      experiencePriceCents: values.priceDollars ? Math.round(Number(values.priceDollars) * 100) : undefined,
                      publish: values.publish,
                    }),
                  }),
                );
              }}
            />
          ) : null}
          {modal.kind === "event-edit" ? (
            <EventEditForm
              name={modal.name}
              busy={busy}
              onCancel={() => setModal(null)}
              onSubmit={async (values) => {
                await run("Event update", () =>
                  fetch("/api/operator/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "update",
                      eventId: modal.id,
                      name: values.name,
                      // "Keep current" leaves the stored experience category alone.
                      ...(values.category ? { experienceCategory: values.category } : {}),
                      experiencePriceCents: values.priceDollars ? Math.round(Number(values.priceDollars) * 100) : null,
                      ...(values.capacity ? { capacity: Number(values.capacity) } : {}),
                      ...(values.priceType ? { priceType: values.priceType } : {}),
                    }),
                  }),
                );
              }}
              onDuplicate={async () => {
                await run("Event duplicate", () =>
                  fetch("/api/operator/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "duplicate", eventId: modal.id }),
                  }),
                );
              }}
              onPublish={async () => {
                await run("Event publish", () =>
                  fetch("/api/operator/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "publish", eventId: modal.id }),
                  }),
                );
              }}
              onUnpublish={async () => {
                await run("Event unpublish", () =>
                  fetch("/api/operator/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "unpublish", eventId: modal.id }),
                  }),
                );
              }}
            />
          ) : null}
          {modal.kind === "user-add" ? (
            <UserCreateForm
              busy={busy}
              onCancel={() => setModal(null)}
              onSubmit={async (values) => {
                await run("User create", () =>
                  fetch("/api/operator/users", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "create",
                      email: values.email,
                      password: values.password,
                      displayName: values.displayName,
                    }),
                  }),
                );
              }}
            />
          ) : null}
          {modal.kind === "user-edit" ? (
            <UserEditForm
              email={modal.email}
              name={modal.name}
              busy={busy}
              onCancel={() => setModal(null)}
              onSubmit={async (values) => {
                await run("User update", () =>
                  fetch("/api/operator/users", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "update", userId: modal.id, displayName: values.displayName }),
                  }),
                );
              }}
            />
          ) : null}
        </ModalFrame>
      ) : null}

      {addingBooking ? (
        <AddBookingModal
          onClose={() => setAddingBooking(false)}
          onCreated={(id) => {
            setAddingBooking(false);
            setMessage(`Booking ${id.slice(0, 8).toUpperCase()} created.`);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function PanelHeader({
  icon: Icon,
  accent,
  title,
  subtitle,
  actionLabel,
  actionTone = "blue",
  onAction,
}: {
  icon: LucideIcon;
  accent: "blue" | "pink";
  title: string;
  subtitle: string;
  actionLabel?: string;
  actionTone?: "blue" | "pink";
  onAction?: () => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            "mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl",
            accent === "blue" ? "bg-[#0088FF]/15 text-[#0088FF]" : "bg-[#FF2D78]/15 text-[#FF2D78]",
          )}
        >
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <h2 className="text-[16px] font-semibold leading-tight">{title}</h2>
          <p className="mt-1 text-[12px] text-white/45">{subtitle}</p>
        </div>
      </div>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold text-white",
            actionTone === "pink" ? "bg-[#FF2D78] shadow-[0_0_18px_rgba(255,45,120,0.35)]" : "bg-[#0088FF] shadow-[0_0_18px_rgba(0,136,255,0.35)]",
          )}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          {actionLabel.replace(/^\+\s*/, "")}
        </button>
      ) : null}
    </div>
  );
}

function CardPhoto({ src }: { src?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="h-10 w-14 shrink-0 rounded-lg object-cover" />
  ) : (
    <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-[9px] text-white/30">No photo</span>
  );
}

function AdminTable({
  headers,
  rows,
  empty,
  highlight,
}: {
  headers: string[];
  rows: React.ReactNode[][];
  empty: string | null;
  highlight?: (index: number) => boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-[12px]">
        <thead>
          <tr className="text-[11px] uppercase tracking-[0.08em] text-white/35">
            {headers.map((header) => (
              <th key={header} className="pb-2 pr-3 font-medium">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <tr>
              <td colSpan={headers.length} className="py-8 text-white/45">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((cells, index) => (
              <tr
                key={index}
                className={cn(
                  "border-t border-white/6",
                  highlight?.(index) ? "bg-[#0088FF]/12 shadow-[inset_0_0_0_1px_rgba(0,136,255,0.18)]" : undefined,
                )}
              >
                {cells.map((cell, cellIndex) => (
                  <td key={cellIndex} className="py-3 pr-3 align-middle text-white/90">
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function ModalFrame({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <button type="button" className="absolute inset-0" aria-label="Close dialog" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg rounded-2xl border border-white/10 bg-[#0c121e] p-5 shadow-2xl">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-[12px] text-white/55">
      <span className="mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

const inputClass =
  "h-10 w-full rounded-xl border border-white/10 bg-[#070b14] px-3 text-[13px] text-white outline-none focus:border-[#0088FF]/50";

function ConfirmForm({
  title,
  body,
  busy,
  requireReason,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  busy: boolean;
  requireReason?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const reasonOk = !requireReason || reason.trim().length >= 3;
  return (
    <div>
      <h3 className="text-[18px] font-semibold">{title}</h3>
      <p className="mt-2 text-[13px] text-white/55">{body}</p>
      {requireReason ? (
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={400}
          placeholder="Reason (required, at least 3 characters)"
          className={`${inputClass} mt-3`}
        />
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3 text-[13px] text-white/70 hover:bg-white/5" disabled={busy}>
          Cancel
        </button>
        <button type="button" onClick={() => onConfirm(reason.trim())} disabled={busy || !reasonOk} className="h-9 rounded-xl bg-[#FF2D78] px-4 text-[13px] font-semibold disabled:opacity-50">
          {busy ? "Working…" : "Confirm"}
        </button>
      </div>
    </div>
  );
}

type VenueFormValues = {
  name: string;
  location: string;
  active: boolean;
  address: string;
  website: string;
  instagram: string;
  description: string;
  contactName: string;
  phone: string;
  businessEmail: string;
  placeCategories: string[];
  photo: File | null;
};

function VenueForm({
  initial,
  busy,
  onCancel,
  onSubmit,
}: {
  initial: (Partial<VenueFormValues> & { id?: string; heroPhotoUrl?: string }) | null;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (values: VenueFormValues) => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [active, setActive] = useState(initial?.active ?? true);
  const [address, setAddress] = useState(initial?.address ?? "");
  const [website, setWebsite] = useState(initial?.website ?? "");
  const [instagram, setInstagram] = useState(initial?.instagram ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [contactName, setContactName] = useState(initial?.contactName ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [businessEmail, setBusinessEmail] = useState(initial?.businessEmail ?? "");
  const [placeCategories, setPlaceCategories] = useState<VenuePlaceCategory[]>(normalizePlaceCategories(initial?.placeCategories ?? []));
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState(initial?.heroPhotoUrl ?? "");
  return (
    <form
      className="max-h-[75vh] space-y-3 overflow-y-auto pr-1"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({
          name: name.trim(),
          location: location.trim() || name.trim(),
          active,
          address: address.trim(),
          website: website.trim(),
          instagram: instagram.trim(),
          description: description.trim(),
          contactName: contactName.trim(),
          phone: phone.trim(),
          businessEmail: businessEmail.trim(),
          placeCategories,
          photo,
        });
      }}
    >
      <h3 className="flex items-center gap-2 text-[18px] font-semibold">
        <Pencil className="h-4 w-4 text-[#0088FF]" aria-hidden />
        {initial?.id ? "Edit venue" : "Add venue"}
      </h3>
      {initial?.id ? <p className="font-mono text-[11px] text-white/40">Venue ID {initial.id}</p> : null}
      <fieldset>
        <legend className="mb-1.5 text-[12px] text-white/55">Venue image</legend>
        <p className="mb-2 text-[11px] leading-5 text-white/40">Upload one photo for this venue. It is used for nightclubs, restaurants, and yachts.</p>
        {photoPreview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoPreview} alt="" className="mb-2 aspect-[16/9] w-full rounded-xl border border-white/10 object-cover" />
        ) : (
          <p className="mb-2 rounded-xl border border-dashed border-white/15 px-3 py-6 text-center text-[12px] text-white/35">No image yet</p>
        )}
        <label className="inline-flex h-9 cursor-pointer items-center rounded-xl bg-[#0088FF] px-4 text-[13px] font-semibold text-white">
          {photo ? "Change image" : "Upload image"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              setPhoto(file);
              if (file) setPhotoPreview(URL.createObjectURL(file));
              event.target.value = "";
            }}
          />
        </label>
        {photo ? <p className="mt-1 text-[11px] text-white/45">{photo.name} uploads when you save.</p> : null}
      </fieldset>
      <Field label="Venue name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-[12px] text-white/55">Categories</legend>
        <div className="flex flex-wrap gap-1.5">
          {VENUE_PLACE_CATEGORIES.map((token) => {
            const on = placeCategories.includes(token);
            return (
              <label
                key={token}
                className={cn(
                  "flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px]",
                  on ? "border-[#0088FF]/60 bg-[#0088FF]/15 text-white" : "border-white/10 text-white/60",
                )}
              >
                <input
                  type="checkbox"
                  className="accent-[#0088FF]"
                  checked={on}
                  onChange={() =>
                    setPlaceCategories((cur) => (cur.includes(token) ? cur.filter((item) => item !== token) : [...cur, token]))
                  }
                />
                {VENUE_PLACE_CATEGORY_LABEL[token]}
              </label>
            );
          })}
        </div>
      </fieldset>
      <Field label="Location / neighborhood">
        <input className={inputClass} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Wynwood" />
      </Field>
      <Field label="Address">
        <input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} />
      </Field>
      <Field label="Website">
        <input className={inputClass} type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" maxLength={200} />
      </Field>
      <Field label="Instagram">
        <input className={inputClass} value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="handle" maxLength={60} />
      </Field>
      <Field label="Description">
        <textarea className={inputClass} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Contact name">
          <input className={inputClass} value={contactName} onChange={(e) => setContactName(e.target.value)} maxLength={80} />
        </Field>
        <Field label="Contact phone">
          <input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
        </Field>
        <Field label="Contact email">
          <input className={inputClass} type="email" value={businessEmail} onChange={(e) => setBusinessEmail(e.target.value)} maxLength={120} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-[13px] text-white/70">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Active in directory (Deactivate hides the venue and blocks new bookings; use Delete (archive) to remove it with history preserved)
      </label>
      <p className="text-[11px] text-white/40">Hours, logo, and extra gallery photos are on the full Venues page. Applicants cannot publish to Discover.</p>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3 text-[13px] text-white/70" disabled={busy}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className="h-9 rounded-xl bg-[#0088FF] px-4 text-[13px] font-semibold disabled:opacity-50">
          {busy ? "Saving…" : "Save venue"}
        </button>
      </div>
    </form>
  );
}

function EventCreateForm({
  busy,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  onCancel: () => void;
  onSubmit: (values: {
    name: string;
    venueName: string;
    localDate: string;
    localTimeText: string;
    officialSourceUrl: string;
    category: string;
    area: string;
    capacity: string;
    priceType: string;
    priceDollars: string;
    publish: boolean;
  }) => Promise<void>;
}) {
  const [capacity, setCapacity] = useState("");
  const [priceType, setPriceType] = useState("");
  const [priceDollars, setPriceDollars] = useState("");
  const [publish, setPublish] = useState(false);
  const [name, setName] = useState("");
  const [venueName, setVenueName] = useState("");
  const [localDate, setLocalDate] = useState("");
  const [localTimeText, setLocalTimeText] = useState("11:00 PM");
  const [officialSourceUrl, setOfficialSourceUrl] = useState("https://wingman.example/events");
  const [category, setCategory] = useState("nightclub");
  const [area, setArea] = useState("Miami");
  return (
    <form
      className="space-y-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({ name, venueName, localDate, localTimeText, officialSourceUrl, category, area, capacity, priceType, priceDollars, publish });
      }}
    >
      <h3 className="text-[18px] font-semibold">Add event</h3>
      <Field label="Event name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
      </Field>
      <Field label="Venue name">
        <input className={inputClass} value={venueName} onChange={(e) => setVenueName(e.target.value)} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <input type="date" className={inputClass} value={localDate} onChange={(e) => setLocalDate(e.target.value)} required />
        </Field>
        <Field label="Time">
          <input className={inputClass} value={localTimeText} onChange={(e) => setLocalTimeText(e.target.value)} required />
        </Field>
      </div>
      <Field label="Category">
        <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="nightclub">Nightclub</option>
          <option value="dinner">Dinner</option>
          <option value="yacht">Yacht</option>
        </select>
      </Field>
      <Field label="Area">
        <input className={inputClass} value={area} onChange={(e) => setArea(e.target.value)} />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Capacity (seats)">
          <input className={inputClass} inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/[^\d]/g, ""))} placeholder="Default" />
        </Field>
        <Field label="Price type">
          <select className={inputClass} value={priceType} onChange={(e) => setPriceType(e.target.value)}>
            <option value="">Use category default</option>
            <option value="per_person">Per person</option>
            <option value="per_booking">Per booking</option>
          </select>
        </Field>
        <Field label="Price (USD)">
          <input className={inputClass} inputMode="decimal" value={priceDollars} onChange={(e) => setPriceDollars(e.target.value)} placeholder="Category price" />
        </Field>
      </div>
      <Field label="Official source URL">
        <input className={inputClass} value={officialSourceUrl} onChange={(e) => setOfficialSourceUrl(e.target.value)} required />
      </Field>
      <label className="flex items-center gap-2 text-[13px] text-white/70">
        <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
        Approve and publish to Discover now
      </label>
      <p className="text-[11px] text-white/40">Created as draft unless you publish. Category prices apply unless you set a listing price.</p>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3 text-[13px] text-white/70" disabled={busy}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className="h-9 rounded-xl bg-[#FF2D78] px-4 text-[13px] font-semibold disabled:opacity-50">
          {busy ? "Saving…" : "Create event"}
        </button>
      </div>
    </form>
  );
}

function EventEditForm({
  name,
  busy,
  onCancel,
  onSubmit,
  onPublish,
  onUnpublish,
  onDuplicate,
}: {
  name: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (values: { name: string; category: string; priceDollars: string; capacity: string; priceType: string }) => Promise<void>;
  onPublish: () => Promise<void>;
  onUnpublish: () => Promise<void>;
  onDuplicate: () => Promise<void>;
}) {
  const [eventName, setEventName] = useState(name);
  const [category, setCategory] = useState("");
  const [priceDollars, setPriceDollars] = useState("");
  const [capacity, setCapacity] = useState("");
  const [priceType, setPriceType] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({ name: eventName, category, priceDollars, capacity, priceType });
      }}
    >
      <h3 className="text-[18px] font-semibold">Edit event</h3>
      <Field label="Event name">
        <input className={inputClass} value={eventName} onChange={(e) => setEventName(e.target.value)} required />
      </Field>
      <Field label="Experience category">
        <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Keep current</option>
          <option value="nightclub">Nightclub ($500 AGREED)</option>
          <option value="dinner">Dinner ($450 AGREED)</option>
          <option value="yacht">Yacht ($400 AGREED)</option>
        </select>
      </Field>
      <Field label="Listing price (USD, optional override)">
        <input className={inputClass} value={priceDollars} onChange={(e) => setPriceDollars(e.target.value)} placeholder="Leave blank to keep / use AGREED_FARES" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Capacity (seats)">
          <input className={inputClass} inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/[^\d]/g, ""))} placeholder="Keep current" />
        </Field>
        <Field label="Price type">
          <select className={inputClass} value={priceType} onChange={(e) => setPriceType(e.target.value)}>
            <option value="">Keep current</option>
            <option value="per_person">Per person</option>
            <option value="per_booking">Per booking</option>
          </select>
        </Field>
      </div>
      <p className="text-[11px] text-white/40">Cutoff, max guests, inclusions, date and archive live in Events ops.</p>
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" disabled={busy} onClick={() => void onDuplicate()} className="inline-flex h-9 items-center gap-1 rounded-xl bg-white/10 px-3 text-[12px] font-semibold disabled:opacity-50">
          Duplicate
        </button>
        <button type="button" disabled={busy} onClick={() => void onPublish()} className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#0088FF] px-3 text-[12px] font-semibold disabled:opacity-50">
          Publish
        </button>
        <button type="button" disabled={busy} onClick={() => void onUnpublish()} className="inline-flex h-9 items-center gap-1 rounded-xl bg-white/10 px-3 text-[12px] font-semibold disabled:opacity-50">
          Unpublish
        </button>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3 text-[13px] text-white/70" disabled={busy}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className="h-9 rounded-xl bg-[#FF2D78] px-4 text-[13px] font-semibold disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function UserCreateForm({
  busy,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  onCancel: () => void;
  onSubmit: (values: { email: string; password: string; displayName: string }) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({ email, password, displayName });
      }}
    >
      <h3 className="text-[18px] font-semibold">Add user</h3>
      <p className="text-[12px] text-white/45">Safe test accounts only (@wingman.test, @example.com, @wingman.local). Production customers sign up themselves.</p>
      <Field label="Display name">
        <input className={inputClass} value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
      </Field>
      <Field label="Email">
        <input type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      <Field label="Temporary password">
        <input type="password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3 text-[13px] text-white/70" disabled={busy}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className="h-9 rounded-xl bg-[#0088FF] px-4 text-[13px] font-semibold disabled:opacity-50">
          {busy ? "Creating…" : "Create user"}
        </button>
      </div>
    </form>
  );
}

function UserEditForm({
  email,
  name,
  busy,
  onCancel,
  onSubmit,
}: {
  email: string;
  name: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (values: { displayName: string }) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(name);
  return (
    <form
      className="space-y-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({ displayName });
      }}
    >
      <h3 className="text-[18px] font-semibold">Edit user</h3>
      <p className="text-[12px] text-white/45">{email}</p>
      <Field label="Display name">
        <input className={inputClass} value={displayName} onChange={(e) => setDisplayName(e.target.value)} required minLength={2} />
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3 text-[13px] text-white/70" disabled={busy}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className="h-9 rounded-xl bg-[#0088FF] px-4 text-[13px] font-semibold disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
