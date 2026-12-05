"use client";

import { cn } from "@/lib/utils";

/** Shared admin cards in the navy / pink phone language. */

export function GlassPanel({
  children,
  accent = "blue",
  className,
}: {
  children: React.ReactNode;
  accent?: "blue" | "pink";
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border border-[#7EC8FF]/30 bg-[#0B4C86]/75 p-4 text-white", accent === "pink" && "border-[#C46B86]/45", className)}>
      {children}
    </section>
  );
}

export function Pill({ tone, children }: { tone: "green" | "amber" | "red" | "blue" | "muted"; children: React.ReactNode }) {
  const styles = {
    green: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/20",
    amber: "bg-amber-500/15 text-amber-300 ring-amber-400/20",
    red: "bg-rose-500/15 text-rose-300 ring-rose-400/20",
    blue: "bg-sky-500/15 text-sky-300 ring-sky-400/20",
    muted: "bg-white/5 text-white/55 ring-white/10",
  } as const;
  return <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset", styles[tone])}>{children}</span>;
}

export function KpiCard({
  label,
  value,
  hint,
  accent = "blue",
}: {
  label: string;
  value: string | number;
  hint?: string;
  accent?: "blue" | "pink";
}) {
  return (
    <GlassPanel accent={accent} className="min-h-[96px]">
      <p className="text-[11px] uppercase tracking-[0.16em] text-white/45">{label}</p>
      <p className="mt-2 text-[28px] font-semibold leading-none tracking-tight text-white">{value}</p>
      {hint ? <p className="mt-2 text-[12px] text-white/40">{hint}</p> : null}
    </GlassPanel>
  );
}

export function ActionBtn({
  label,
  tone = "muted",
  onClick,
  disabled,
  type = "button",
}: {
  label: string;
  tone?: "muted" | "pink" | "blue" | "danger";
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-50",
        tone === "muted" && "border border-[#7EC8FF]/35 bg-[#082E58] text-white",
        tone === "pink" && "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white",
        tone === "blue" && "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white",
        tone === "danger" && "border border-[#C46B86]/55 bg-[#C46B86]/20 text-[#F3B4C4]",
      )}
    >
      {label}
    </button>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-4 py-10 text-center">
      <p className="text-[14px] font-medium text-white/80">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-[12px] text-white/45">{body}</p>
    </div>
  );
}

export function money(cents: number | null | undefined) {
  const n = Number(cents ?? 0);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n / 100);
}
