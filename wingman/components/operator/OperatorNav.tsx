"use client";

import { cn } from "@/lib/utils";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Secondary operator links kept under AdminShell (Andy reference nav is primary). */
const LINKS = [
  { href: "/operator/directory", label: "Directory" },
  { href: "/operator/andy-venues", label: "Andy 30" },
  { href: "/operator/venues", label: "Applications" },
  { href: "/operator/wingmen", label: "Wingmen" },
  { href: "/operator/payments", label: "Payments" },
  { href: "/operator/content", label: "Content" },
  { href: "/admin", label: "Today" },
] as const;

export function OperatorNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Operator tools" className="mb-4 flex flex-wrap gap-1.5">
      {LINKS.map((link) => {
        const active =
          link.href === "/admin" ? pathname === "/admin" : pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            className={cn(
              "rounded-full border px-3 py-1 text-[11px]",
              active
                ? "border-[#FF2D78]/50 bg-[#FF2D78]/15 text-white"
                : "border-white/10 text-white/55 hover:border-white/20 hover:text-white",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
