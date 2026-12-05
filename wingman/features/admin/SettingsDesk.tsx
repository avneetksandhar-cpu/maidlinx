"use client";

import { DeskHeading, DeskSearch, Notice, deskCard, deskGradient, deskInput, miamiWhen, money } from "@/features/admin/business-ui";
import { Bell, Building2, ChevronLeft, ChevronRight, History, Pencil, Plug, Shield, Ship, UtensilsCrossed, Wine } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

type Price = {
  slug: string;
  label: string;
  amountCents: number;
  currency: string;
  basis: string;
  guests: string;
  updatedAt: string | null;
  inheritCount: number;
  customCount: number;
};
type Listing = {
  id: string;
  name: string;
  venueName: string;
  category: string;
  photo: string | null;
  currency: string;
  amountCents: number | null;
  mode: "category" | "custom";
  explicit: boolean;
  updatedAt: string | null;
  visibility: string;
};
type Desk = {
  canEditFees: boolean;
  prices: Price[];
  listings: Listing[];
  availability: { paused: boolean; reason: string; updatedAt: string | null; scope: string; minBookingCents: number | null; minUpdatedAt: string | null };
  notifications: {
    emailConfigured: boolean;
    smsConfigured: boolean;
    emailVerified: boolean;
    smsVerified: boolean;
    recent: Array<{ channel: string; kind: string; status: string; error: string | null; recipient: string; at: string | null }>;
  };
  business: { market: string; timezone: string; stripeMode: string; customerFeeBps: number; supplierCommissionBps: number; minBookingCents: number; updatedAt: string | null };
  staff: Array<{ id: string; name: string; role: string }>;
  connections: {
    stripeMode: string;
    livePayments: boolean;
    stripeConfigured: boolean;
    emailConfigured: boolean;
    emailVerified: boolean;
    smsConfigured: boolean;
    smsVerified: boolean;
    ticketmasterConfigured: boolean;
    eventSyncConfigured: boolean;
    note: string;
    sync: Array<{ slug?: string; status?: string; started_at?: string }>;
  };
  activity: Array<{ actor: string; action: string; entityType: string; entityId: string; fromState: string | null; toState: string | null; at: string | null }>;
};

const ICONS = {
  nightclub: Wine,
  dinner: UtensilsCrossed,
  yacht: Ship,
} as const;

export function SettingsDesk() {
  const params = useSearchParams();
  const router = useRouter();
  const section = params.get("section") || "";
  const slug = params.get("slug") || "";
  const listingId = params.get("id") || "";
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(params.get("q") || "");

  const load = useCallback(async (q = "") => {
    setError("");
    const response = await fetch(`/api/operator/settings/desk${q ? `?q=${encodeURIComponent(q)}` : ""}`, { cache: "no-store" });
    const payload = (await response.json()) as Desk & { error?: string };
    if (!response.ok) {
      setError(payload.error || "Settings are unavailable.");
      return;
    }
    setDesk(payload);
  }, []);

  useEffect(() => {
    void load(section === "listings" ? query : "");
  }, [load, section, query]);

  function open(next: Record<string, string>) {
    const search = new URLSearchParams(next);
    router.push(`/operator/settings?${search.toString()}`);
  }

  if (!desk && !error) {
    return <div className="px-4 py-6 text-[#B7D4EE]">Loading settings…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-[760px] overflow-x-hidden px-3 pb-28 pt-4 text-white sm:px-6">
      {section ? (
        <button type="button" onClick={() => router.push("/operator/settings")} className="mb-2 inline-flex h-11 items-center gap-1 text-[15px] font-semibold text-[#D5E8F8]">
          <ChevronLeft className="h-5 w-5" aria-hidden /> Settings
        </button>
      ) : null}
      <DeskHeading title={titleFor(section, slug, desk)} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!section && desk ? <Home desk={desk} onOpen={open} /> : null}
      {section === "price" && desk ? <PriceEditor desk={desk} slug={slug} onSaved={() => void load()} /> : null}
      {section === "listings" && desk ? <ListingList desk={desk} query={query} onQuery={setQuery} onOpen={(id) => open({ section: "listing", id })} /> : null}
      {section === "listing" && desk ? <ListingEditor listing={desk.listings.find((row) => row.id === listingId) ?? null} onSaved={() => void load(query)} /> : null}
      {section === "availability" && desk ? <AvailabilityEditor desk={desk} onSaved={() => void load()} /> : null}
      {section === "notifications" && desk ? <Notifications desk={desk} /> : null}
      {section === "staff" && desk ? <Staff desk={desk} /> : null}
      {section === "business" && desk ? <Business desk={desk} onSaved={() => void load()} /> : null}
      {section === "connections" && desk ? <Connections desk={desk} /> : null}
      {section === "activity" && desk ? <Activity desk={desk} /> : null}
    </div>
  );
}

function titleFor(section: string, slug: string, desk: Desk | null): string {
  if (section === "price") return desk?.prices.find((row) => row.slug === slug)?.label ?? "Edit price";
  if (section === "listings" || section === "listing") return "Listing prices";
  if (section === "availability") return "Booking availability";
  if (section === "notifications") return "Notifications";
  if (section === "staff") return "Staff access";
  if (section === "business") return "Business details";
  if (section === "connections") return "Connections";
  if (section === "activity") return "Activity history";
  return "Settings";
}

function RowButton({ icon, title, detail, onClick, trailing }: { icon: ReactNode; title: string; detail: string; onClick: () => void; trailing?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[72px] w-full items-center gap-3 border-b border-[#7EC8FF]/15 px-3 py-3 text-left last:border-0">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#082E58] text-[#3EC6FF]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold">{title}</span>
        <span className="block truncate text-[13px] text-[#B7D4EE]">{detail}</span>
      </span>
      {trailing ?? <ChevronRight className="h-4 w-4 text-[#9EC4E4]" aria-hidden />}
    </button>
  );
}

function Home({ desk, onOpen }: { desk: Desk; onOpen: (next: Record<string, string>) => void }) {
  const price = desk.prices.map((row) => `${row.label.split("s")[0]} ${money(row.amountCents, row.currency)}`).join(" · ");
  return (
    <div className="mt-4 space-y-3">
      <section className={deskCard}>
        <p className="px-4 pt-4 text-[13px] font-semibold uppercase tracking-[0.14em] text-[#9EC4E4]">Prices</p>
        {desk.prices.map((row) => {
          const Icon = ICONS[row.slug as keyof typeof ICONS] ?? Wine;
          return (
            <RowButton
              key={row.slug}
              icon={<Icon className="h-5 w-5" aria-hidden />}
              title={row.label}
              detail={`${money(row.amountCents, row.currency)} · ${row.basis} · ${row.guests}`}
              onClick={() => onOpen({ section: "price", slug: row.slug })}
              trailing={<Pencil className="h-4 w-4 text-[#D5E8F8]" aria-hidden />}
            />
          );
        })}
        <RowButton icon={<ChevronRight className="h-5 w-5" aria-hidden />} title="Individual listing prices" detail="Events and venues" onClick={() => onOpen({ section: "listings" })} />
      </section>
      <section className={deskCard}>
        <RowButton icon={<Shield className="h-5 w-5" aria-hidden />} title="Booking availability" detail={desk.availability.paused ? "Paused" : "Open"} onClick={() => onOpen({ section: "availability" })} />
        <RowButton icon={<Bell className="h-5 w-5" aria-hidden />} title="Notifications" detail={desk.notifications.emailConfigured ? "Email configured" : "Email is not configured"} onClick={() => onOpen({ section: "notifications" })} />
        <RowButton icon={<Shield className="h-5 w-5" aria-hidden />} title="Staff access" detail={`${desk.staff.length} staff accounts`} onClick={() => onOpen({ section: "staff" })} />
        <RowButton icon={<Building2 className="h-5 w-5" aria-hidden />} title="Business details" detail={`${desk.business.market} · ${desk.business.timezone.replace("_", " ")}`} onClick={() => onOpen({ section: "business" })} />
        <RowButton icon={<Plug className="h-5 w-5" aria-hidden />} title="Connections" detail={`Stripe ${desk.connections.stripeMode === "test" ? "Test" : desk.connections.stripeMode} · Live ${desk.connections.livePayments ? "on" : "not on"}`} onClick={() => onOpen({ section: "connections" })} />
        <RowButton icon={<History className="h-5 w-5" aria-hidden />} title="Activity history" detail="Recent staff changes" onClick={() => onOpen({ section: "activity" })} />
      </section>
      <p className="text-[12px] text-[#9EC4E4]">{price}. Confirmed bookings keep the price that was paid.</p>
    </div>
  );
}

function PriceEditor({ desk, slug, onSaved }: { desk: Desk; slug: string; onSaved: () => void }) {
  const price = desk.prices.find((row) => row.slug === slug);
  const [amount, setAmount] = useState(price ? (price.amountCents / 100).toFixed(2) : "");
  const [busy, setBusy] = useState<"saving" | "saved" | "">("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (price && busy !== "saving") setAmount((price.amountCents / 100).toFixed(2));
  }, [price?.updatedAt]);
  if (!price) return <Notice tone="error">That category is not in the catalog.</Notice>;
  async function save() {
    if (!price) return;
    setBusy("saving");
    setError("");
    try {
      const response = await fetch("/api/operator/settings/desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_price", slug: price.slug, amount, expectedUpdatedAt: price.updatedAt }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error || "The price was not saved. Your amount is still here.");
        setBusy("");
        return;
      }
      setBusy("saved");
      onSaved();
    } catch {
      setError("The price was not saved. Your amount is still here.");
      setBusy("");
    }
  }
  return (
    <div className="mt-4">
      <section className={`${deskCard} p-4`}>
        <p className="text-[14px] text-[#B7D4EE]">Current price {money(price.amountCents, price.currency)}</p>
        <label className="mt-3 block text-[13px] text-[#B7D4EE]">
          Amount
          <input inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setBusy(""); }} aria-label={`${price.label} price`} className={`${deskInput} mt-1 text-[28px] font-bold`} />
        </label>
        <p className="mt-3 text-[15px]">{price.currency.toUpperCase()} · {price.basis}</p>
        <p className="text-[15px] text-[#D5E8F8]">{price.guests}. Guest allowance is separate and is not changed by this save.</p>
        <p className="mt-3 text-[14px] leading-6 text-[#B7D4EE]">
          {price.inheritCount} listings use this category price and will show the new amount. {price.customCount} custom prices stay as they are.
        </p>
        <Notice tone="error">{error}</Notice>
        {busy === "saved" ? <Notice tone="ok">Saved. Open customer pages read this from the live catalog within about 2 seconds. Confirmed bookings keep their paid price.</Notice> : null}
      </section>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#7EC8FF]/20 bg-[#061329]/95 px-3 py-3 pl-[84px] backdrop-blur lg:pl-[252px]">
        <button type="button" disabled={busy === "saving"} onClick={() => void save()} className={`mx-auto flex h-12 w-full max-w-[760px] items-center justify-center rounded-2xl text-[16px] font-semibold ${deskGradient}`}>
          {busy === "saving" ? "Saving" : busy === "saved" ? "Saved" : "Save price"}
        </button>
      </div>
    </div>
  );
}

function ListingList({ desk, query, onQuery, onOpen }: { desk: Desk; query: string; onQuery: (value: string) => void; onOpen: (id: string) => void }) {
  return (
    <div className="mt-2">
      <DeskSearch value={query} onChange={onQuery} label="Search listings" placeholder="Search events or venues" />
      <ul className="mt-3 space-y-2">
        {desk.listings.length === 0 ? <li className="text-[14px] text-[#B7D4EE]">No listings match.</li> : null}
        {desk.listings.map((row) => (
          <li key={row.id}>
            <button type="button" onClick={() => onOpen(row.id)} className={`${deskCard} flex w-full items-center gap-3 p-3 text-left`}>
              {row.photo ? <img src={row.photo} alt="" className="h-14 w-14 rounded-2xl object-cover" /> : <span className="h-14 w-14 rounded-2xl bg-[#123A62]" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-semibold">{row.name}</span>
                <span className="block truncate text-[13px] text-[#B7D4EE]">{row.venueName} · {row.amountCents != null ? money(row.amountCents, row.currency) : "No price"}</span>
                <span className="text-[12px] text-[#9EC4E4]">{row.mode === "custom" ? "Custom price" : "Using category price"} · {row.visibility}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ListingEditor({ listing, onSaved }: { listing: Listing | null; onSaved: () => void }) {
  const [amount, setAmount] = useState(listing?.amountCents != null ? (listing.amountCents / 100).toFixed(2) : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    if (listing?.amountCents != null) setAmount((listing.amountCents / 100).toFixed(2));
  }, [listing?.updatedAt]);
  if (!listing) return <Notice tone="error">Reload listing prices and choose one again.</Notice>;
  async function save(clear: boolean) {
    if (!listing) return;
    setBusy(clear ? "clear" : "save");
    setError("");
    const response = await fetch("/api/operator/settings/desk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: clear ? "clear_listing" : "save_listing", id: listing.id, amount, expectedUpdatedAt: listing.updatedAt }),
    });
    const payload = (await response.json()) as { error?: string };
    setBusy("");
    if (!response.ok) {
      setError(payload.error || "That price was not saved. Your amount is still here.");
      return;
    }
    onSaved();
  }
  return (
    <div className="mt-4">
      <section className={`${deskCard} p-4`}>
        <div className="flex gap-3">
          {listing.photo ? <img src={listing.photo} alt="" className="h-16 w-16 rounded-2xl object-cover" /> : <span className="h-16 w-16 rounded-2xl bg-[#123A62]" />}
          <div>
            <p className="text-[18px] font-bold">{listing.name}</p>
            <p className="text-[14px] text-[#B7D4EE]">{listing.venueName}</p>
            <p className="text-[13px] text-[#9EC4E4]">{listing.mode === "custom" ? "Custom price" : "Using category price"}{listing.explicit ? " · saved on this listing" : ""}</p>
          </div>
        </div>
        <label className="mt-4 block text-[13px] text-[#B7D4EE]">
          Amount
          <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-label="Listing price" className={`${deskInput} mt-1 text-[28px] font-bold`} />
        </label>
        <p className="mt-2 text-[13px] text-[#9EC4E4]">{listing.currency.toUpperCase()} · {listing.visibility}. Drafts and archived listings stay off Discover.</p>
        <Notice tone="error">{error}</Notice>
        <button type="button" disabled={busy !== ""} onClick={() => void save(true)} className="mt-3 h-12 w-full rounded-2xl border border-[#7EC8FF]/40 text-[15px] font-semibold">
          Use category price
        </button>
      </section>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#7EC8FF]/20 bg-[#061329]/95 px-3 py-3 pl-[84px] backdrop-blur lg:pl-[252px]">
        <button type="button" disabled={busy !== ""} onClick={() => void save(false)} className={`mx-auto flex h-12 w-full max-w-[760px] items-center justify-center rounded-2xl text-[16px] font-semibold ${deskGradient}`}>
          {busy === "save" ? "Saving" : "Save price"}
        </button>
      </div>
    </div>
  );
}

function AvailabilityEditor({ desk, onSaved }: { desk: Desk; onSaved: () => void }) {
  const [paused, setPaused] = useState(desk.availability.paused);
  const [reason, setReason] = useState(desk.availability.reason || "");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  async function save() {
    setError("");
    setOk("");
    const response = await fetch("/api/operator/settings/desk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_availability", paused, reason, expectedUpdatedAt: desk.availability.updatedAt }),
    });
    const payload = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(payload.error || "Availability was not saved.");
      return;
    }
    setOk(paused ? "New bookings are paused. Existing paid bookings are unchanged." : "New bookings are open.");
    onSaved();
  }
  return (
    <section className={`${deskCard} mt-4 p-4`}>
      <p className="text-[15px] leading-6 text-[#D5E8F8]">{desk.availability.scope}</p>
      <p className="mt-2 text-[14px] text-[#B7D4EE]">Currently {desk.availability.paused ? "Paused" : "Open"}.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setPaused(false)} className={`h-12 rounded-full font-semibold ${paused ? "border border-[#7EC8FF]/35" : deskGradient}`}>Open</button>
        <button type="button" onClick={() => setPaused(true)} className={`h-12 rounded-full font-semibold ${paused ? deskGradient : "border border-[#7EC8FF]/35"}`}>Paused</button>
      </div>
      <label className="mt-3 block text-[13px] text-[#B7D4EE]">
        Reason
        <input value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Availability reason" className={`${deskInput} mt-1`} />
      </label>
      <Notice tone="error">{error}</Notice>
      <Notice tone="ok">{ok}</Notice>
      <button type="button" onClick={() => void save()} className={`mt-3 h-12 w-full rounded-2xl font-semibold ${deskGradient}`}>Save changes</button>
    </section>
  );
}

function Notifications({ desk }: { desk: Desk }) {
  const notes = desk.notifications;
  return (
    <div className="mt-4 space-y-3">
      <section className={`${deskCard} p-4 text-[15px] leading-6`}>
        <p>Email is {notes.emailConfigured ? "configured" : "not configured"}. {notes.emailConfigured ? (notes.emailVerified ? "A successful delivery is on file." : "No successful delivery is stored, so health is not verified.") : "Nothing is sent until email is configured."}</p>
        <p className="mt-2">SMS is {notes.smsConfigured ? "configured" : "not configured"}. {notes.smsVerified ? "A successful SMS is on file." : "No successful SMS is stored."}</p>
      </section>
      <ul className={`${deskCard} divide-y divide-[#7EC8FF]/15`}>
        {notes.recent.length === 0 ? <li className="p-4 text-[14px] text-[#B7D4EE]">No delivery rows are stored.</li> : null}
        {notes.recent.map((row, index) => (
          <li key={`${row.at}-${index}`} className="p-4 text-[14px]">
            <p className="font-semibold capitalize">{row.channel} · {row.kind.replace(/_/g, " ")} · {row.status}</p>
            <p className="text-[#B7D4EE]">{row.recipient} · {miamiWhen(row.at)}</p>
            {row.error ? <p className="text-[#F6D5DE]">{row.error === "not_configured" ? "Not sent. The provider is not configured." : row.error}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Staff({ desk }: { desk: Desk }) {
  return (
    <div className="mt-4 space-y-3">
      <section className={`${deskCard} p-4 text-[15px] leading-6 text-[#D5E8F8]`}>
        <p>Operators can view payments, refund Stripe test payments, and edit prices. Only a product admin can change marketplace fees. Customers cannot open this screen. Role changes stay on the server.</p>
        <Link href="/operator/users" className="mt-2 inline-flex h-11 items-center font-semibold text-[#3EC6FF]">Open customers</Link>
      </section>
      <ul className={`${deskCard} divide-y divide-[#7EC8FF]/15`}>
        {desk.staff.map((row) => (
          <li key={row.id} className="flex items-center justify-between px-4 py-3">
            <span className="font-semibold">{row.name}</span>
            <span className="text-[13px] capitalize text-[#B7D4EE]">{row.role}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Business({ desk, onSaved }: { desk: Desk; onSaved: () => void }) {
  const [customer, setCustomer] = useState(String(desk.business.customerFeeBps));
  const [supplier, setSupplier] = useState(String(desk.business.supplierCommissionBps));
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  async function save() {
    if (!desk.canEditFees) return;
    setError("");
    const response = await fetch("/api/operator/settings/desk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_fees",
        customerFeeBps: Number(customer),
        supplierCommissionBps: Number(supplier),
        expectedUpdatedAt: desk.business.updatedAt,
      }),
    });
    const payload = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(payload.error || "Fees were not saved.");
      return;
    }
    setOk("Saved.");
    onSaved();
  }
  return (
    <section className={`${deskCard} mt-4 p-4 text-[15px]`}>
      <p>Market {desk.business.market}</p>
      <p className="text-[#B7D4EE]">Timezone {desk.business.timezone}</p>
      <p className="text-[#B7D4EE]">Stored Stripe mode {desk.business.stripeMode}. Live is not switched on here.</p>
      <p className="mt-2 text-[#B7D4EE]">Minimum booking {money(desk.business.minBookingCents)}</p>
      <p className="mt-3 text-[13px] text-[#9EC4E4]">Marketplace fees are basis points. Only a product admin can change them.</p>
      <label className="mt-3 block text-[13px] text-[#B7D4EE]">Customer fee bps
        <input value={customer} onChange={(event) => setCustomer(event.target.value)} disabled={!desk.canEditFees} className={`${deskInput} mt-1`} />
      </label>
      <label className="mt-3 block text-[13px] text-[#B7D4EE]">Supplier commission bps
        <input value={supplier} onChange={(event) => setSupplier(event.target.value)} disabled={!desk.canEditFees} className={`${deskInput} mt-1`} />
      </label>
      <Notice tone="error">{error}</Notice>
      <Notice tone="ok">{ok}</Notice>
      {desk.canEditFees ? <button type="button" onClick={() => void save()} className={`mt-3 h-12 w-full rounded-2xl font-semibold ${deskGradient}`}>Save changes</button> : <p className="mt-3 text-[14px] text-[#B7D4EE]">You can view these values. Fee changes stay with the product admin.</p>}
    </section>
  );
}

function Connections({ desk }: { desk: Desk }) {
  const row = desk.connections;
  const [open, setOpen] = useState(false);
  const line = (label: string, configured: boolean, verified: boolean | null) => (
    <li className="flex items-center justify-between gap-3 border-b border-[#7EC8FF]/15 py-3 last:border-0">
      <span>{label}</span>
      <span className="text-right text-[13px] text-[#B7D4EE]">{configured ? "Configured" : "Not configured"}{verified == null ? "" : verified ? " · verified" : " · not verified"}</span>
    </li>
  );
  return (
    <section className={`${deskCard} mt-4 p-4`}>
      <ul>
        {line(`Stripe ${row.stripeMode === "test" ? "Test" : row.stripeMode === "live" ? "Live" : "Unconfigured"}`, row.stripeConfigured, null)}
        {line("Email", row.emailConfigured, row.emailVerified)}
        {line("SMS", row.smsConfigured, row.smsVerified)}
        {line("Event import", row.ticketmasterConfigured, null)}
      </ul>
      <p className="mt-3 text-[14px] text-[#D5E8F8]">{row.note} {row.livePayments ? "Live flag is on." : "Live flag is off."}</p>
      <button type="button" onClick={() => setOpen((value) => !value)} className="mt-3 h-11 text-[14px] font-semibold text-[#3EC6FF]">{open ? "Hide technical detail" : "Technical detail"}</button>
      {open ? (
        <ul className="text-[13px] text-[#9EC4E4]">
          <li>Checkout uses Stripe {row.stripeMode}. This screen cannot turn live payments on.</li>
          <li>Event sync secret {row.eventSyncConfigured ? "is present" : "is missing"}.</li>
          {row.sync.map((item) => (
            <li key={String(item.slug)}>Last {item.slug} sync: {item.status || "none"} {item.started_at ? miamiWhen(String(item.started_at)) : ""}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Activity({ desk }: { desk: Desk }) {
  return (
    <ul className={`${deskCard} mt-4 divide-y divide-[#7EC8FF]/15`}>
      {desk.activity.length === 0 ? <li className="p-4 text-[14px] text-[#B7D4EE]">No audit rows yet.</li> : null}
      {desk.activity.map((row, index) => (
        <li key={`${row.at}-${index}`} className="px-4 py-3 text-[14px]">
          <p className="font-semibold">{row.actor}</p>
          <p className="text-[#B7D4EE]">{row.action.replace(/_/g, " ")} · {row.entityType} {row.entityId.slice(0, 8)}</p>
          <p className="text-[12px] text-[#9EC4E4]">{miamiWhen(row.at)} · {row.toState || row.fromState || "recorded"}</p>
        </li>
      ))}
    </ul>
  );
}
