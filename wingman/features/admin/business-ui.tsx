"use client";

import { Search } from "lucide-react";
import type { ReactNode } from "react";

export const deskCard = "rounded-[24px] border border-[#7EC8FF]/30 bg-[#0B4C86]/75 shadow-[0_12px_32px_rgba(2,12,32,0.22)]";
export const deskGradient = "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white shadow-[0_8px_20px_rgba(26,86,240,0.28)]";
export const deskInput =
  "h-12 w-full rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-4 text-[16px] text-white outline-none placeholder:text-[#9EC4E4] focus:border-[#3EC6FF]";

export function money(cents: number, currency = "usd"): string {
  const code = /^[a-z]{3}$/i.test(currency) ? currency.toUpperCase() : "USD";
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: code });
}

export function miamiWhen(value: string | null | undefined, withTime = true): string {
  if (!value) return "No date";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No date";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(date);
}

const tones = {
  paid: "bg-[#1E8A4A] text-white",
  refunded: "bg-[#C46B86] text-white",
  pending: "bg-[#C9A15B] text-[#1A1204]",
  failed: "bg-[#9B3A4A] text-white",
  muted: "bg-[#123A62] text-[#D5E8F8]",
} as const;

export function StatusPill({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return <span className={`inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-semibold capitalize ${tones[tone]}`}>{children}</span>;
}

export function DeskSearch({ value, onChange, label, placeholder }: { value: string; onChange: (value: string) => void; label: string; placeholder: string }) {
  return (
    <label className="relative mt-4 block">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9EC4E4]" aria-hidden />
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={label} className={`${deskInput} pl-11`} />
    </label>
  );
}

export function DeskHeading({ title }: { title: string }) {
  return <h1 className="text-[32px] font-bold leading-none tracking-[-0.03em] text-white">{title}</h1>;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "ok"; children: ReactNode }) {
  if (!children) return null;
  const color = tone === "error" ? "border-[#C46B86]/50 bg-[#3A1A28] text-[#F6D5DE]" : tone === "ok" ? "border-[#1E8A4A]/40 bg-[#0E2E22] text-[#D7F5E3]" : "border-[#7EC8FF]/30 bg-[#082E58] text-[#D5E8F8]";
  return <p className={`mt-3 rounded-2xl border px-4 py-3 text-[14px] leading-5 ${color}`}>{children}</p>;
}
