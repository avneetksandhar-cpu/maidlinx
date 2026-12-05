"use client";

import { ADMIN_GROUPS, PhoneAdminNav, PhoneBrand } from "@/features/admin/PhoneAdminChrome";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { Bell, LogOut, Search, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";

/**
 * Approved primary labels preserved (Users stays Users — mockup "Customers" would conflict).
 * Event Sync / Analytics / Promotions / Live Ops added without removing existing destinations.
 */
const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/admin": {
    title: "Overview",
    subtitle: "Today in Miami. Bookings, tonight’s events, and what needs attention.",
  },
  "/operator/directory": {
    title: "Venues",
    subtitle: "Add, edit, publish, or archive venues in the Miami directory.",
  },
  "/operator/venues": {
    title: "Venue review",
    subtitle: "Approve or reject venue applications before Discover.",
  },
  "/admin/events": {
    title: "Listings",
    subtitle: "Events, venues, and imports.",
  },
  "/operator/events": {
    title: "Door List",
    subtitle: "Check guests in for tonight in Miami.",
  },
  "/operator/bookings": {
    title: "Bookings",
    subtitle: "Confirm fulfillment, assign Wingmen, and review Stripe payments.",
  },
  "/operator/users": {
    title: "Customers",
    subtitle: "Search members, edit permitted fields, suspend or reactivate.",
  },
  "/operator/customers": {
    title: "Customers",
    subtitle: "Search members, edit permitted fields, suspend or reactivate.",
  },
  "/operator/wingmen": {
    title: "Wingmen",
    subtitle: "Review Wingman profiles, approvals and availability.",
  },
  "/operator/applicants": {
    title: "Wingman applicants",
    subtitle: "Review pending Wingman applications.",
  },
  "/operator/payments": {
    title: "Payments",
    subtitle: "Stripe payments, refunds and platform revenue.",
  },
  "/operator/support": {
    title: "Support",
    subtitle: "Resolve real customer and operator support requests.",
  },
  "/operator/settings": {
    title: "Settings",
    subtitle: "Admin pricing, launch controls, and operator configuration.",
  },
  "/operator/ops": {
    title: "Live ops",
    subtitle: "Paid bookings, venue confirmations, assignments, and cancellations — real Neon data.",
  },
  "/operator/event-sync": {
    title: "Imports",
    subtitle: "Last checked, review queue, and sync history.",
  },
  "/operator/analytics": {
    title: "Reports",
    subtitle: "Paid revenue, conversion, and category mix from real Neon rows.",
  },
  "/operator/promotions": {
    title: "Promotions",
    subtitle: "Discount and referral codes with expiry, limits, and redemption counts.",
  },
};

type SearchHit = { type: string; id: string; title: string; subtitle: string; href: string };
type Note = { id: string; label: string; detail: string; href: string };

function metaFor(pathname: string) {
  const exact = PAGE_META[pathname];
  if (exact) return exact;
  const hit = Object.entries(PAGE_META).find(([path]) => path !== "/admin" && pathname.startsWith(path));
  return hit?.[1] ?? {
    title: "Admin",
    subtitle: "Manage venues, events, bookings and users on WINGMAN.",
  };
}

export function AdminShell({ children, messages }: { children: React.ReactNode; messages?: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteCount, setNoteCount] = useState(messages ?? 0);
  const page = useMemo(() => metaFor(pathname), [pathname]);
  const peopleCanvas =
    pathname.startsWith("/operator/users") ||
    pathname.startsWith("/operator/customers") ||
    pathname.startsWith("/operator/wingmen") ||
    pathname.startsWith("/operator/payments") ||
    pathname.startsWith("/operator/analytics") ||
    pathname.startsWith("/operator/settings") ||
    pathname.startsWith("/operator/bookings");
  const name = user?.displayName || "Admin";
  const role = user?.role === "owner" || user?.productRole === "admin" ? "Admin" : "Operator";

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/operator/admin-home")
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { openMessages?: number; notifications?: Note[] };
      })
      .then((payload) => {
        if (cancelled || !payload) return;
        setNotes(payload.notifications ?? []);
        setNoteCount(payload.openMessages ?? payload.notifications?.length ?? 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void fetch(`/api/operator/search?q=${encodeURIComponent(query.trim())}`)
        .then(async (response) => (response.ok ? ((await response.json()) as { results: SearchHit[] }) : { results: [] }))
        .then((payload) => setHits(payload.results ?? []))
        .catch(() => setHits([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [query]);

  async function signOut() {
    await logout();
    router.replace("/auth");
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    if (hits[0]) {
      router.push(hits[0].href);
    } else {
      router.push(`/operator/bookings?q=${encodeURIComponent(value)}`);
    }
    setSearchOpen(false);
  }

  const sidebar = (
    <div className="relative flex h-full flex-col overflow-hidden bg-[#04101F] px-3 py-5">
      <Link href="/admin" className="relative z-10 px-2">
        <PhoneBrand />
      </Link>

      <nav className="relative z-10 mt-6 flex flex-1 flex-col gap-4 overflow-y-auto pb-28" aria-label="Admin">
        {ADMIN_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/35">{group.title}</p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = item.match(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-xl px-3 text-[14px] transition",
                    active ? "bg-[#1A56F0]/25 text-white" : "text-white/70 hover:bg-white/5 hover:text-white",
                  )}
                >
                  <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[#3EC6FF]" : "text-white/45")} aria-hidden />
                  <span className="truncate">{item.label}</span>
                  {item.label === "Support" && noteCount > 0 ? (
                    <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF2D78] px-1 text-[10px] text-white">{noteCount}</span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* CSS/SVG Miami palms + soft skyline — solid black silhouettes, no stock art */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 overflow-hidden" aria-hidden>
        <div className="absolute inset-0 bg-gradient-to-t from-[#1A56F0]/35 via-[#073B68]/20 to-transparent" />
        <svg viewBox="0 0 240 160" className="absolute bottom-0 left-0 w-full" fill="none" preserveAspectRatio="xMidYMax meet">
          <defs>
            <radialGradient id="palmGlow" cx="50%" cy="85%" r="65%">
              <stop offset="0%" stopColor="#1A56F0" stopOpacity="0.7" />
              <stop offset="55%" stopColor="#073B68" stopOpacity="0.28" />
              <stop offset="100%" stopColor="transparent" />
            </radialGradient>
          </defs>
          <ellipse cx="120" cy="152" rx="150" ry="32" fill="url(#palmGlow)" />
          {/* Soft distant skyline — subdued so palms stay the focus */}
          <g fill="#0a0e16" opacity="0.55">
            <rect x="18" y="118" width="14" height="42" rx="1" />
            <rect x="36" y="104" width="18" height="56" rx="1" />
            <rect x="58" y="122" width="12" height="38" rx="1" />
            <rect x="168" y="120" width="16" height="40" rx="1" />
            <rect x="188" y="108" width="20" height="52" rx="1" />
            <rect x="212" y="124" width="14" height="36" rx="1" />
          </g>
          {/* Solid black palm silhouettes — trunks + arched fronds */}
          <g fill="#05070b">
            {/* Left mid palm */}
            <path d="M50 160 C49 138 48.5 120 51 104 C51.8 98 54.5 98 55.2 104 C57 122 57.5 140 58 160 Z" />
            <path d="M53 105 C38 100 22 94 8 92 C18 86 34 90 48 100 C50 102 52 104 53 105 Z" />
            <path d="M52 102 C36 90 22 74 14 58 C28 66 42 80 50 96 C51 98 52 100 52 102 Z" />
            <path d="M53 100 C46 78 44 56 48 36 C54 52 56 74 55 96 C54.5 98 53.5 99 53 100 Z" />
            <path d="M55 100 C62 78 72 56 88 40 C78 58 68 78 58 96 C57 98 56 99 55 100 Z" />
            <path d="M56 102 C72 92 90 80 108 74 C94 84 76 94 60 100 C58 101 57 102 56 102 Z" />
            <path d="M56 106 C74 104 94 106 112 112 C94 110 74 108 58 107 C57 106.5 56.5 106 56 106 Z" />
            {/* Center tall palm (hero) */}
            <path d="M116 160 C114.5 132 114 106 117 80 C118 72 121.5 72 122.5 80 C125 106 125.5 134 126 160 Z" />
            <path d="M119 82 C98 74 74 64 52 60 C68 52 92 62 112 76 C115 78 117 80 119 82 Z" />
            <path d="M118 78 C96 60 78 38 70 16 C88 28 104 50 114 72 C115 74 117 76 118 78 Z" />
            <path d="M120 76 C114 48 116 22 122 2 C128 22 130 48 124 74 C123 75 121 76 120 76 Z" />
            <path d="M122 78 C140 54 160 32 182 18 C164 36 146 56 128 74 C126 76 124 77 122 78 Z" />
            <path d="M123 82 C148 72 174 66 198 66 C176 76 150 80 128 84 C126 84 124 83 123 82 Z" />
            <path d="M123 86 C146 88 170 94 192 104 C168 96 146 90 128 87 C126 86.5 124 86 123 86 Z" />
            {/* Right foreground palm */}
            <path d="M176 160 C174.5 136 174 114 177 94 C178 88 181.5 88 182.5 94 C185 116 185.5 138 186 160 Z" />
            <path d="M179 96 C160 90 140 82 122 80 C138 72 158 80 172 92 C174 94 177 95 179 96 Z" />
            <path d="M178 92 C158 76 142 54 136 34 C150 46 164 66 174 86 C175 88 177 90 178 92 Z" />
            <path d="M180 90 C176 66 178 44 184 26 C190 44 192 66 184 88 C183 89 181 90 180 90 Z" />
            <path d="M182 92 C196 72 214 54 234 44 C218 58 200 74 186 88 C185 89 183 91 182 92 Z" />
            <path d="M183 96 C202 90 222 88 240 90 C222 96 202 98 186 98 C185 97.5 184 97 183 96 Z" />
            <path d="M183 100 C200 104 218 112 234 122 C214 112 198 104 186 101 C185 100.5 184 100 183 100 Z" />
            {/* Small accent palm, far left */}
            <path d="M26 160 C25.2 146 25 136 27 126 C27.6 121 30.2 121 30.8 126 C32.2 136 32.5 148 33 160 Z" />
            <path d="M28.5 127 C16 122 6 116 0 112 C8 106 18 112 26 122 C27 124 28 126 28.5 127 Z" />
            <path d="M28 124 C18 112 14 98 16 86 C22 96 26 110 28.5 120 C28.5 122 28.2 123 28 124 Z" />
            <path d="M30 124 C38 110 50 100 64 94 C54 104 42 114 32 122 C31 123 30.5 123.5 30 124 Z" />
            <path d="M31 128 C44 128 58 132 70 138 C56 134 42 130 32 129 C31.5 128.5 31.2 128 31 128 Z" />
          </g>
        </svg>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh overflow-x-hidden bg-gradient-to-b from-[#061329] to-[#073B68] text-white">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[240px] border-r border-[#7EC8FF]/15 lg:block">{sidebar}</aside>
      <PhoneAdminNav noteCount={noteCount} onSignOut={() => void signOut()} />

      <div className="min-w-0 overflow-x-hidden pl-[72px] lg:pl-[240px]">
        <header className={`${peopleCanvas ? "hidden" : "hidden lg:block"} sticky top-0 z-30 border-b border-[#7EC8FF]/15 bg-[#061329]/90 px-3 py-2 backdrop-blur-xl lg:px-6`}>
          <div className="flex min-w-0 items-center gap-3">
            <div className="min-w-0 lg:hidden">
              <PhoneBrand />
            </div>
            <p className="hidden min-w-0 truncate text-[15px] font-semibold text-white lg:block">{page.title}</p>
            <div className="ml-auto hidden min-w-0 flex-1 items-center gap-2 lg:flex lg:justify-end">
              <form onSubmit={search} className="relative min-w-0 flex-1 lg:max-w-[420px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" aria-hidden />
                <input
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
                  placeholder="Search venues, events, users, bookings..."
                  className="h-10 w-full rounded-full border border-white/10 bg-[#0d121c] py-2 pl-10 pr-4 text-[13px] outline-none ring-[#0088FF]/0 placeholder:text-white/35 focus:border-[#0088FF]/40 focus:ring-2 focus:ring-[#0088FF]/20"
                />
                {searchOpen && hits.length > 0 ? (
                  <div className="absolute left-0 right-0 top-11 z-40 overflow-hidden rounded-2xl border border-white/10 bg-[#0d121c] shadow-2xl">
                    {hits.map((hit) => (
                      <Link
                        key={`${hit.type}-${hit.id}`}
                        href={hit.href}
                        className="block border-b border-white/5 px-4 py-2.5 text-[13px] last:border-0 hover:bg-white/5"
                        onMouseDown={(event) => event.preventDefault()}
                      >
                        <span className="block text-white">{hit.title}</span>
                        <span className="block text-[11px] text-white/40">
                          {hit.type} · {hit.subtitle}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </form>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setBellOpen((value) => !value);
                    setAccountOpen(false);
                  }}
                  className="relative flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[#0d121c]"
                  aria-label="Notifications"
                  aria-expanded={bellOpen}
                >
                  <Bell className="h-4 w-4" />
                  {noteCount > 0 ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#FF2D78] shadow-[0_0_8px_#FF2D78]" /> : null}
                </button>
                {bellOpen ? (
                  <div className="absolute right-0 top-12 z-40 w-72 overflow-hidden rounded-2xl border border-white/10 bg-[#0d121c] shadow-2xl">
                    <p className="border-b border-white/10 px-3 py-2 text-[11px] uppercase tracking-[0.16em] text-white/40">Notifications</p>
                    {notes.length === 0 ? <p className="px-3 py-4 text-[13px] text-white/45">No open system events.</p> : null}
                    {notes.slice(0, 6).map((note) => (
                      <Link key={note.id} href={note.href} className="block border-b border-white/5 px-3 py-2.5 text-[13px] last:border-0 hover:bg-white/5" onClick={() => setBellOpen(false)}>
                        <span className="block">{note.label}</span>
                        <span className="block text-[11px] text-white/40">{note.detail}</span>
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen((value) => !value);
                    setBellOpen(false);
                  }}
                  className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-[#0d121c] px-2 pr-3"
                  aria-expanded={accountOpen}
                  aria-haspopup="menu"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#0088FF] to-[#FF2D78] text-[11px] font-semibold">
                    {name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden text-left sm:block">
                    <span className="block text-[12px] leading-4">{name}</span>
                    <span className="block text-[10px] text-white/45">{role}</span>
                  </span>
                </button>
                {accountOpen ? (
                  <div role="menu" className="absolute right-0 top-12 w-44 rounded-xl border border-white/10 bg-[#0d121c] p-1 shadow-lg">
                    <Link href="/operator/settings" role="menuitem" className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-[13px] text-white/80 hover:bg-white/5" onClick={() => setAccountOpen(false)}>
                      <Settings className="h-3.5 w-3.5" aria-hidden />
                      Settings
                    </Link>
                    <button type="button" role="menuitem" onClick={() => void signOut()} className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-[13px] text-white/80 hover:bg-white/5">
                      <LogOut className="h-3.5 w-3.5" aria-hidden />
                      Sign out
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </header>
        <div className="min-w-0 overflow-x-hidden">{children}</div>
      </div>
    </div>
  );
}
