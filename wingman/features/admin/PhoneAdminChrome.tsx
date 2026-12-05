"use client";

import {
  Activity,
  CalendarDays,
  CreditCard,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Percent,
  Settings,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ComponentType } from "react";

export function PhoneBrand({ href = "/admin" }: { href?: string }) {
  return (
    <Link href={href} className="flex min-h-11 items-center gap-3">
      <img src="/brand/logo-icon.png" alt="" width={32} height={32} className="h-8 w-8 object-contain mix-blend-screen" />
      <span className="shrink-0 bg-white/25" style={{ width: 1, height: 16 }} aria-hidden />
      <span className="text-[17px] font-medium tracking-tight text-white/90">Admin</span>
    </Link>
  );
}

export function PhoneAdminHeader({ backHref }: { backHref?: string }) {
  if (backHref) {
    return (
      <div className="px-4 pt-2">
        <Link href={backHref} className="inline-flex min-h-11 items-center text-[15px] font-medium text-white/75">
          Back
        </Link>
      </div>
    );
  }
  return (
    <header className="flex items-center gap-3 px-4 pt-[max(0.7rem,env(safe-area-inset-top))]">
      <PhoneBrand />
    </header>
  );
}

type NavItem = {
  href: string;
  label: string;
  short: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
  match: (path: string) => boolean;
};

function listingsPath(path: string) {
  return (
    path.startsWith("/admin/events") ||
    path.startsWith("/operator/directory") ||
    path.startsWith("/operator/venues") ||
    path.startsWith("/operator/andy-venues") ||
    path.startsWith("/operator/event-sync") ||
    path.startsWith("/operator/events/health")
  );
}

export const ADMIN_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Daily work",
    items: [
      { href: "/admin", label: "Overview", short: "Home", icon: LayoutDashboard, match: (path) => path === "/admin" },
      { href: "/admin/events", label: "Listings", short: "Listings", icon: LayoutGrid, match: listingsPath },
      {
        href: "/operator/bookings",
        label: "Bookings",
        short: "Bookings",
        icon: CalendarDays,
        match: (path) => path.startsWith("/operator/bookings") || path.startsWith("/operator/ops"),
      },
      {
        href: "/operator/events",
        label: "Door List",
        short: "Door",
        icon: Users,
        match: (path) => path.startsWith("/operator/events") && !path.startsWith("/operator/events/health"),
      },
    ],
  },
  {
    title: "People",
    items: [
      {
        href: "/operator/users",
        label: "Customers",
        short: "Customers",
        icon: Users,
        match: (path) => path.startsWith("/operator/users") || path.startsWith("/operator/customers"),
      },
      {
        href: "/operator/wingmen",
        label: "Wingmen",
        short: "Wingmen",
        icon: UserCheck,
        match: (path) => path.startsWith("/operator/wingmen") || path.startsWith("/operator/applicants"),
      },
      {
        href: "/operator/support",
        label: "Support",
        short: "Support",
        icon: MessageSquare,
        match: (path) => path.startsWith("/operator/support"),
      },
    ],
  },
  {
    title: "Business",
    items: [
      { href: "/operator/payments", label: "Payments", short: "Payments", icon: CreditCard, match: (path) => path.startsWith("/operator/payments") },
      { href: "/operator/analytics", label: "Reports", short: "Reports", icon: Activity, match: (path) => path.startsWith("/operator/analytics") },
      {
        href: "/operator/settings",
        label: "Settings",
        short: "Settings",
        icon: Settings,
        match: (path) => path.startsWith("/operator/settings") || path.startsWith("/operator/content"),
      },
      {
        href: "/operator/promotions",
        label: "Promotions",
        short: "Promos",
        icon: Percent,
        match: (path) => path.startsWith("/operator/promotions"),
      },
    ],
  },
];

const RAIL = ADMIN_GROUPS[0].items;

export const LISTING_SECTIONS = [
  { href: "/admin/events", label: "Events", match: (path: string) => path.startsWith("/admin/events") },
  {
    href: "/operator/directory",
    label: "Venues",
    match: (path: string) => path.startsWith("/operator/directory") || path.startsWith("/operator/venues") || path.startsWith("/operator/andy-venues"),
  },
  {
    href: "/operator/event-sync",
    label: "Imports",
    match: (path: string) => path.startsWith("/operator/event-sync") || path.startsWith("/operator/events/health"),
  },
];

export function ListingSwitch() {
  const path = usePathname();
  return (
    <div className="flex gap-2 overflow-x-auto px-4 pt-3" role="tablist" aria-label="Listings">
      {LISTING_SECTIONS.map((item) => {
        const on = item.match(path);
        return (
          <Link
            key={item.href}
            href={item.href}
            role="tab"
            aria-selected={on}
            className={`inline-flex h-11 shrink-0 items-center rounded-full px-4 text-[14px] font-semibold ${on ? "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white" : "border border-[#7EC8FF]/35 text-[#D5E8F8]"}`}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

export function PhoneAdminNav({ noteCount = 0, onSignOut }: { noteCount?: number; onSignOut?: () => void }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const listingsOn = listingsPath(path);
  const dailyOn = RAIL.some((item) => item.short !== "Listings" && item.match(path));
  const moreOn = !dailyOn && !listingsOn;

  return (
    <>
      <nav
        className="fixed inset-y-0 left-0 z-40 flex w-[72px] flex-col items-center gap-1 border-r border-[#7EC8FF]/15 bg-[#04101F] px-1 pt-[max(0.55rem,env(safe-area-inset-top))] lg:hidden"
        aria-label="Admin"
      >
        <Link href="/admin" className="mb-1 flex h-11 w-11 items-center justify-center" aria-label="Overview">
          <img src="/brand/logo-icon.png" alt="" width={28} height={28} className="h-7 w-7 object-contain mix-blend-screen" />
        </Link>
        {RAIL.map((item) => {
          const on = item.short === "Listings" ? listingsOn && !more : item.match(path);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? "page" : undefined}
              onClick={() => setMore(false)}
              className={`flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 text-[10px] font-medium leading-none ${on ? "bg-[#1A56F0] text-white" : "text-white/55"}`}
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={on ? 2.25 : 1.75} aria-hidden />
              {item.short}
            </Link>
          );
        })}
        <button
          type="button"
          aria-expanded={more}
          aria-haspopup="dialog"
          onClick={() => setMore((open) => !open)}
          className={`flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 text-[10px] font-medium leading-none ${more || moreOn ? "bg-[#1A56F0] text-white" : "text-white/55"}`}
        >
          <Menu className="h-[18px] w-[18px]" strokeWidth={more || moreOn ? 2.25 : 1.75} aria-hidden />
          More
        </button>
      </nav>
      {more ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Admin menu">
          <button type="button" className="absolute inset-0 bg-black/55" aria-label="Close menu" onClick={() => setMore(false)} />
          <aside className="absolute bottom-0 left-[72px] top-0 w-[min(248px,calc(100vw-72px))] overflow-y-auto border-r border-[#7EC8FF]/15 bg-[#04182E] px-3 py-4">
            {ADMIN_GROUPS.map((group) => (
              <div key={group.title} className="mb-4">
                <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/35">{group.title}</p>
                {group.items.map((item) => {
                  const on = item.match(path);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={on ? "page" : undefined}
                      onClick={() => setMore(false)}
                      className={`flex min-h-11 items-center gap-3 rounded-xl px-2 text-[15px] ${on ? "bg-[#1A56F0]/30 text-white" : "text-white/80"}`}
                    >
                      <Icon className={`h-4 w-4 ${on ? "text-[#3EC6FF]" : "text-white/45"}`} aria-hidden />
                      <span>{item.label}</span>
                      {item.label === "Support" && noteCount > 0 ? (
                        <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF2D78] px-1 text-[10px] text-white">{noteCount}</span>
                      ) : null}
                    </Link>
                  );
                })}
                {group.title === "Daily work" ? (
                  <div className="ml-8 mt-1 grid gap-1">
                    {LISTING_SECTIONS.map((section) => {
                      const on = section.match(path);
                      return (
                        <Link
                          key={section.href}
                          href={section.href}
                          onClick={() => setMore(false)}
                          className={`flex h-11 items-center rounded-lg px-2 text-[14px] ${on ? "text-[#3EC6FF]" : "text-[#B7D4EE]"}`}
                        >
                          {section.label}
                        </Link>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ))}
            {onSignOut ? (
              <button type="button" onClick={() => { setMore(false); onSignOut(); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-[15px] text-white/70">
                <LogOut className="h-4 w-4" aria-hidden />
                Sign out
              </button>
            ) : null}
          </aside>
        </div>
      ) : null}
    </>
  );
}
