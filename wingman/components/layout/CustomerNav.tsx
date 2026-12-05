"use client";

import { useCartCount } from "@/lib/cart/use-cart";
import { useScrollChrome } from "@/lib/ui/use-scroll-chrome";
import { cn } from "@/lib/utils";
import { CalendarDays, Home, Search, ShoppingBag, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Tab-bar height, including the iPhone home indicator. Legal links are not part of this bar. */
export const CUSTOMER_NAV_OFFSET = "calc(4.5rem + env(safe-area-inset-bottom))";

/** Bottom padding for a scrolling page so the last card clears the fixed tab bar. */
export const CUSTOMER_PAGE_PADDING = "calc(4.5rem + env(safe-area-inset-bottom) + 1.25rem)";

/** Same clearance when a pay button is fixed just above the tab bar. */
export const CUSTOMER_PAYBAR_PADDING = "calc(4.5rem + env(safe-area-inset-bottom) + 6.5rem)";

const LEGAL_LINKS = [
  { href: "/legal/terms", label: "Terms" },
  { href: "/legal/privacy", label: "Privacy" },
  { href: "/about", label: "About Wingman" },
];

const ITEMS = [
  { href: "/discover", label: "Discover", icon: Home, match: ["/discover", "/home", "/experience", "/place"] },
  { href: "/search", label: "Search", icon: Search, match: ["/search", "/map"] },
  { href: "/cart", label: "Cart", icon: ShoppingBag, match: ["/cart", "/checkout"] },
  { href: "/bookings", label: "My Bookings", icon: CalendarDays, match: ["/bookings", "/booking", "/requests"] },
  { href: "/profile", label: "Profile", icon: UserRound, match: ["/profile", "/account"] },
] as const;

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function measure() {
      const height = window.visualViewport?.height ?? window.innerHeight;
      setOpen(window.innerHeight - height > 160);
    }
    measure();
    viewport.addEventListener("resize", measure);
    return () => viewport.removeEventListener("resize", measure);
  }, []);
  return open;
}

export function CustomerNav({ cartCount, persistent = false }: { cartCount?: number; persistent?: boolean }) {
  const pathname = usePathname();
  const liveCount = useCartCount();
  const count = cartCount ?? liveCount;
  const { navHidden } = useScrollChrome();
  const keyboardOpen = useKeyboardOpen();
  const pinned =
    persistent ||
    ["/discover", "/search", "/map", "/bookings", "/cart", "/checkout", "/profile"].some(
      (path) => pathname === path || pathname.startsWith(`${path}/`),
    );
  const hidden = keyboardOpen || (!pinned && navHidden);
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!persistent) return;
    setPortalRoot(document.body);
  }, [persistent]);

  const bar = (
    <nav
      aria-label="Main navigation"
      className={cn(
        "fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-[#09090D]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl transition-transform duration-300 ease-out",
        hidden ? "translate-y-full" : "translate-y-0",
      )}
    >
      <div className="mx-auto grid h-[4.5rem] max-w-[430px] grid-cols-5 items-center">
        {ITEMS.map((item) => {
          const active = item.match.some((path) => pathname === path || pathname.startsWith(`${path}/`));
          const profileActive = item.href === "/profile" && active;
          const Icon = item.icon;
          // From Search, Discover must replace — otherwise Back re-enters /search?step=* and feels trapped.
          const leaveSearchForDiscover =
            item.href === "/discover" && (pathname === "/search" || pathname.startsWith("/search/"));
          return (
            <Link
              key={item.href}
              href={item.href}
              replace={leaveSearchForDiscover}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-11 flex-col items-center justify-center gap-1 py-2 text-[10px] transition active:scale-95",
                active ? (profileActive ? "text-cyan-300" : "text-[#FF1478]") : "text-white/45",
              )}
            >
              {profileActive ? (
                <span className="absolute bottom-1 h-0.5 w-4 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
              ) : null}
              <Icon size={18} aria-hidden />
              {item.label}
              {item.href === "/cart" && count > 0 ? (
                <span className="absolute right-[22%] top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ff2d87] px-1 text-[9px] text-white">{count}</span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );

  if (portalRoot) return createPortal(bar, portalRoot);
  return bar;
}

/** Legal links that used to sit in the fixed tab bar. They scroll with the page. */
export function CustomerLegalFooter() {
  return (
    <footer className="mx-auto w-full max-w-[430px] px-4 pt-10 text-center text-[10px] leading-4 text-white/35">
      {LEGAL_LINKS.map((link, index) => (
        <span key={link.href}>
          {index > 0 ? <span className="px-1">·</span> : null}
          <Link href={link.href} className="underline-offset-2 hover:underline">
            {link.label}
          </Link>
        </span>
      ))}
    </footer>
  );
}
