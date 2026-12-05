"use client";

import { WingmanMark } from "@/components/brand/WingmanMark";
import { useCartCount } from "@/lib/cart/use-cart";
import { CalendarDays, Compass, Heart, Info, LifeBuoy, Menu, Moon, Search, ShoppingBag, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type MenuHandlers = {
  discoverActive?: boolean;
  tonightActive?: boolean;
  onDiscover?: () => void;
  onTonight?: () => void;
};

type HomeMenuApi = {
  openMenu: () => void;
  setHandlers: (handlers: MenuHandlers) => void;
  claimLauncher: () => () => void;
};

const HomeMenuContext = createContext<HomeMenuApi | null>(null);

function isStaffPath(pathname: string) {
  return (
    pathname.startsWith("/operator") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/owner") ||
    pathname.startsWith("/partner") ||
    pathname.startsWith("/checkin") ||
    pathname.startsWith("/beta-status") ||
    pathname.startsWith("/host") ||
    pathname === "/venue" ||
    pathname.startsWith("/venue/")
  );
}

/** Screens that own an in-header HomeMenuButton — never show the floating overlay (avoids covering page labels). */
function hideFloatingLauncher(pathname: string) {
  return (
    pathname === "/map" ||
    pathname.startsWith("/map/") ||
    pathname.startsWith("/bookings") ||
    pathname.startsWith("/profile") ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/legal") ||
    pathname.startsWith("/venues/apply")
  );
}

export function HomeMenuProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [likesTab, setLikesTab] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setLikesTab(pathname.startsWith("/bookings") && params.get("tab") === "likes");
  }, [pathname]);
  const [handlers, setHandlersState] = useState<MenuHandlers>({});
  const [claimed, setClaimed] = useState(false);
  const claims = useRef(0);
  const staff = isStaffPath(pathname);
  const splash = pathname === "/";

  const claimLauncher = useCallback(() => {
    claims.current += 1;
    setClaimed(true);
    return () => {
      claims.current = Math.max(0, claims.current - 1);
      setClaimed(claims.current > 0);
    };
  }, []);

  const api = useMemo<HomeMenuApi>(
    () => ({
      openMenu: () => setOpen(true),
      setHandlers: (next) => setHandlersState(next),
      claimLauncher,
    }),
    [claimLauncher],
  );

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  function close() {
    setOpen(false);
  }

  function tonight() {
    if (handlers.onTonight) handlers.onTonight();
    else router.push("/discover?filter=tonight");
    close();
  }

  return (
    <HomeMenuContext.Provider value={api}>
      {children}
      {open && !staff ? (
        <div className="fixed inset-0 z-[70] bg-[#09090D] text-[#F6F1E7]" role="dialog" aria-label="Menu">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(255,20,120,0.22),transparent_68%)]" />
          <div className="relative mx-auto flex h-full w-full max-w-[430px] flex-col px-6 pt-[max(1rem,env(safe-area-inset-top))]">
            <div className="flex items-start justify-between">
              <div>
                <Link
                  href="/discover"
                  onClick={() => {
                    handlers.onDiscover?.();
                    close();
                  }}
                  className="flex items-center gap-3"
                >
                  <WingmanMark size={36} />
                  <span className="text-[12px] font-semibold tracking-[0.22em]">WINGMAN</span>
                </Link>
                <p className="mt-2 text-sm text-[#C8C0B4]">Miami, handled.</p>
              </div>
              <button type="button" onClick={close} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]" aria-label="Close menu">
                <X size={18} className="pointer-events-none" />
              </button>
            </div>
            <nav className="mt-8 space-y-1">
              <MenuRow
                href="/discover"
                label="Discover"
                icon={Compass}
                active={Boolean(handlers.discoverActive)}
                onNavigate={() => {
                  handlers.onDiscover?.();
                  close();
                }}
              />
              <MenuRow label="Tonight" icon={Moon} active={Boolean(handlers.tonightActive)} onNavigate={tonight} />
              <MenuRow href="/search" label="Search" icon={Search} onNavigate={close} />
              <CartMenuRow onNavigate={close} />
              <MenuRow href="/bookings" label="My Bookings" icon={CalendarDays} onNavigate={close} />
              <MenuRow href="/bookings?tab=likes" label="My Likes" icon={Heart} active={likesTab} onNavigate={close} />
              <div className="my-3 h-px bg-white/10" />
              <MenuRow href="/profile" label="Profile" icon={UserRound} onNavigate={close} />
              <MenuRow href="/profile/support" label="Support" icon={LifeBuoy} onNavigate={close} />
              <MenuRow href="/about" label="About Us" icon={Info} active={pathname === "/about"} onNavigate={close} />
            </nav>
            <div className="mt-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => {
                  close();
                  window.dispatchEvent(new Event("wm-add-home"));
                }}
                className="text-sm text-[#C8C0B4]"
              >
                Add to Home Screen
              </button>
              <p className="mt-4 text-[11px] text-[#C8C0B4]">
                <Link href="/legal/terms" onClick={close} className="underline-offset-2 hover:underline">Terms</Link>
                <span className="px-1.5">·</span>
                <Link href="/legal/privacy" onClick={close} className="underline-offset-2 hover:underline">Privacy</Link>
                <span className="px-1.5">·</span>
                <Link href="/about" onClick={close} className="underline-offset-2 hover:underline">About</Link>
              </p>
            </div>
          </div>
        </div>
      ) : null}
      {!open && !staff && !splash && !claimed && !hideFloatingLauncher(pathname) ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed z-[60] flex h-11 w-11 items-center justify-center rounded-full bg-[#09090D] text-[#F6F1E7] ring-1 ring-white/15"
          style={{ top: "max(0.5rem, env(safe-area-inset-top))", right: "max(1rem, calc(50% - 215px + 1rem))" }}
          aria-label="Open menu"
        >
          <Menu size={18} />
        </button>
      ) : null}
    </HomeMenuContext.Provider>
  );
}

function CartMenuRow({ onNavigate }: { onNavigate: () => void }) {
  const cartCount = useCartCount();
  return <MenuRow href="/cart" label="Cart" icon={ShoppingBag} detail={cartCount > 0 ? String(cartCount) : undefined} onNavigate={onNavigate} />;
}

export function useHomeMenu() {
  const value = useContext(HomeMenuContext);
  if (!value) throw new Error("Home menu is unavailable");
  return value;
}

export function HomeMenuButton({ className }: { className?: string }) {
  const pathname = usePathname();
  const { openMenu, claimLauncher } = useHomeMenu();
  const staff = isStaffPath(pathname);

  useEffect(() => {
    if (staff) return;
    return claimLauncher();
  }, [claimLauncher, staff]);

  if (staff) return null;

  return (
    <button
      type="button"
      onClick={openMenu}
      className={className ?? "flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05] text-[#F6F1E7]"}
      aria-label="Open menu"
    >
      <Menu size={18} />
    </button>
  );
}

function MenuRow({
  href,
  label,
  icon: Icon,
  active = false,
  detail,
  onNavigate,
}: {
  href?: string;
  label: string;
  icon: typeof Compass;
  active?: boolean;
  detail?: string;
  onNavigate: () => void;
}) {
  const className = `flex h-12 w-full items-center gap-3 rounded-xl px-3 text-[15px] transition-colors ${active ? "bg-[#FF1478]/12 text-[#F6F1E7]" : "text-[#C8C0B4]"}`;
  const icon = <Icon size={18} className={active ? "text-[#FF6FA6]" : "text-[#C8C0B4]"} />;
  const body = (
    <>
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {detail ? <span className="text-xs text-[#C8C0B4]">{detail}</span> : null}
    </>
  );
  if (!href) {
    return (
      <button type="button" onClick={onNavigate} className={className} aria-current={active ? "page" : undefined}>
        {body}
      </button>
    );
  }
  return (
    <Link href={href} onClick={onNavigate} className={className} aria-current={active ? "page" : undefined}>
      {body}
    </Link>
  );
}
