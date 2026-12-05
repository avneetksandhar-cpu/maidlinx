"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/home", label: "Home", match: ["/home", "/explore", "/discover"] },
  { href: "/search", label: "Search", match: ["/search"] },
  { href: "/bookings", label: "Bookings", match: ["/bookings", "/tonight", "/orders"] },
  { href: "/profile", label: "Profile", match: ["/profile", "/account"] },
];

export function NightNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-[#1d2430] bg-[#05070b]">
      <div className="mx-auto grid max-w-3xl grid-cols-3">
        {items.map((item) => {
          const active = item.match.some((path) => pathname === path || pathname.startsWith(`${path}/`));
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`py-4 text-center text-[11px] font-medium tracking-[0.08em] ${active ? "text-[#ff2478]" : "text-[#8f8f98]"}`}
            >
              {item.label.toUpperCase()}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
