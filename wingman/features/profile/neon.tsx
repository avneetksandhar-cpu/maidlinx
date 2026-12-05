"use client";

import { CustomerNav, CUSTOMER_PAGE_PADDING } from "@/components/layout/CustomerNav";
import { WingmanMark } from "@/components/brand/WingmanMark";
import { cn } from "@/lib/utils";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export function AccountBackdrop({ children, pad = true }: { children: ReactNode; pad?: boolean }) {
  return (
    <main
      className="relative mx-auto min-h-dvh max-w-[430px] overflow-x-hidden text-white"
      style={{
        paddingBottom: pad ? CUSTOMER_PAGE_PADDING : undefined,
        background: "#050816",
      }}
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 80% 40% at 50% -10%, rgba(37,99,235,0.35), transparent 60%), radial-gradient(ellipse 50% 30% at 100% 0%, rgba(88,28,135,0.28), transparent 55%)",
        }}
      />
      <div className="relative">{children}</div>
      <CustomerNav />
    </main>
  );
}

export function AccountTopBar({ title, backHref }: { title?: string; backHref?: string }) {
  return (
    <header className="sticky top-0 z-40 grid grid-cols-[44px_1fr_44px] items-center border-b border-cyan-400/15 bg-[#050816]/95 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-xl">
      {backHref ? (
        <Link
          href={backHref}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-cyan-400/35 bg-[#0C1428] text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.22)]"
          aria-label="Back"
        >
          <ChevronLeft size={22} />
        </Link>
      ) : (
        <span className="flex items-center gap-2">
          <WingmanMark size={28} priority />
        </span>
      )}
      {title ? <h1 className="text-center text-base font-semibold">{title}</h1> : <span />}
      <span className="flex justify-end">{title ? <WingmanMark size={28} /> : null}</span>
    </header>
  );
}

export function GlowCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-cyan-400/30 bg-[#0C1428]/90 shadow-[0_0_22px_rgba(34,211,238,0.14)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function ProfileAvatar({
  name,
  photoUrl,
  size = 72,
  ringClassName = "from-cyan-300 via-blue-500 to-purple-500 shadow-[0_0_18px_rgba(34,211,238,0.45)]",
}: {
  name: string;
  photoUrl?: string | null;
  size?: number;
  ringClassName?: string;
}) {
  const initials = name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "W";
  return (
    <div
      className={cn("rounded-full bg-gradient-to-br p-[2px]", ringClassName)}
      style={{ width: size, height: size }}
    >
      <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#07101F] text-lg font-semibold">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <span aria-hidden>{initials}</span>
        )}
      </div>
    </div>
  );
}

export function IdentityBadge({ verified }: { verified: boolean }) {
  if (!verified) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-cyan-300/50 bg-cyan-400/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.25)]">
      <span aria-hidden>✓</span> Identity checked
    </span>
  );
}
