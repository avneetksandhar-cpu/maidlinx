"use client";

import { Camera, ChevronRight, Pencil, Search, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

export const peoplePageClass = "min-h-dvh overflow-x-hidden bg-transparent px-3 py-4 text-white sm:px-6 sm:py-6";
export const peopleGradient =
  "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white shadow-[0_8px_20px_rgba(26,86,240,0.32)]";
export const peopleCardClass =
  "rounded-[28px] border border-[#7EC8FF]/35 bg-[#0B4C86]/80 shadow-[0_16px_40px_rgba(2,12,32,0.28)]";
export const peopleInputClass =
  "h-12 w-full rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-4 text-[15px] text-white outline-none placeholder:text-[#9EC4E4] focus:border-[#3EC6FF]";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export function PeopleSearch({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <label className="relative mt-4 block">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9EC4E4]" aria-hidden />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
        className="h-12 w-full rounded-2xl border border-[#7EC8FF]/40 bg-[#0A3E72] pl-11 pr-4 text-[15px] text-white shadow-sm outline-none placeholder:text-[#9EC4E4] focus:border-[#3EC6FF]"
      />
    </label>
  );
}

export function PeopleFilters({
  options,
  value,
  onChange,
}: {
  options: Array<{ key: string; label: string }>;
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="mt-3 flex gap-2" role="tablist">
      {options.map((option) => {
        const on = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(option.key)}
            className={`inline-flex h-11 items-center rounded-full px-4 text-[14px] font-semibold ${on ? peopleGradient : "border border-[#7EC8FF]/35 bg-[#082E58] text-white"}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function PersonPhoto({
  name,
  photoUrl,
  profileId,
  className,
  rounded = "rounded-[22px]",
  face = true,
}: {
  name: string;
  photoUrl?: string | null;
  profileId?: string | null;
  className?: string;
  rounded?: string;
  face?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);
  const show = Boolean(photoUrl) && !failed;
  return (
    <span
      data-profile-id={profileId || undefined}
      data-profile-photo={show ? "saved" : "placeholder"}
      className={`relative block overflow-hidden bg-[#123A62] ${rounded} ${className ?? ""}`}
    >
      {show ? (
        <img
          src={photoUrl!}
          alt=""
          className={`h-full w-full object-cover ${face ? "object-[center_18%]" : "object-center"}`}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-[#B7D4EE]">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0A2C4E] text-[#9EC4E4]">
            <UserRound className="h-7 w-7" aria-hidden />
          </span>
          <span className="text-[13px] font-semibold">Add photo</span>
          {initials(name) ? <span className="sr-only">{initials(name)}</span> : null}
        </span>
      )}
    </span>
  );
}

const statusTone = {
  green: "bg-[#1E8A4A] text-white",
  amber: "bg-[#C9A15B] text-[#1A1204]",
  red: "bg-[#C46B86] text-white",
  pink: "bg-[#C46B86] text-white",
} as const;

export function PersonCard({
  name,
  role,
  photoUrl,
  profileId,
  href,
  editHref,
  status,
}: {
  name: string;
  role: string;
  photoUrl?: string | null;
  profileId: string;
  href: string;
  editHref: string;
  status?: { label: string; tone: keyof typeof statusTone } | null;
}) {
  return (
    <article data-people-card={profileId} className={`${peopleCardClass} p-3`}>
      <PersonPhoto name={name} photoUrl={photoUrl} profileId={profileId} className="aspect-[16/10] w-full" rounded="rounded-[20px]" />
      <div className="px-1 pb-1 pt-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="line-clamp-2 text-[20px] font-bold leading-tight tracking-[-0.02em] text-white">{name}</h2>
            <p className="mt-0.5 text-[14px] text-[#B7D4EE]">{role}</p>
          </div>
          {status ? (
            <p className={`mt-0.5 inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[12px] font-semibold ${statusTone[status.tone]}`}>
              {status.label}
            </p>
          ) : null}
        </div>
        <div className="mt-4 flex gap-2">
          <Link href={href} className={`inline-flex h-12 flex-1 items-center justify-center rounded-2xl text-[15px] font-semibold ${peopleGradient}`}>
            View profile
          </Link>
          <Link
            href={editHref}
            aria-label={`Edit ${name}`}
            className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#7EC8FF]/45 bg-[#082E58] text-white"
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </div>
    </article>
  );
}

export function PersonCardSkeleton() {
  return (
    <div className={`${peopleCardClass} animate-pulse p-3`} aria-hidden>
      <div className="aspect-[16/10] w-full rounded-[20px] bg-white/10" />
      <div className="px-1 pb-1 pt-3">
        <div className="h-5 w-2/3 rounded bg-white/10" />
        <div className="mt-2 h-4 w-1/3 rounded bg-white/10" />
        <div className="mt-4 flex gap-2">
          <div className="h-12 flex-1 rounded-2xl bg-white/10" />
          <div className="h-12 w-12 rounded-2xl bg-white/10" />
        </div>
      </div>
    </div>
  );
}

export function ProfileRow({
  icon,
  title,
  subtitle,
  open,
  onToggle,
  children,
  href,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  open?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#123E6E] text-[#8FD0FF]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold text-white">{title}</span>
        {open ? null : <span className="block truncate text-[13px] text-[#B7D4EE]">{subtitle}</span>}
      </span>
      <ChevronRight className={`h-4 w-4 shrink-0 text-[#9EC4E4] ${open ? "rotate-90" : ""}`} aria-hidden />
    </>
  );
  return (
    <div className="border-b border-[#7EC8FF]/15 last:border-0">
      {href ? (
        <Link href={href} className="flex min-h-11 w-full items-center gap-3 px-4 py-3.5 text-left">
          {body}
        </Link>
      ) : (
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-11 w-full items-center gap-3 px-4 py-3.5 text-left">
          {body}
        </button>
      )}
      {open && children ? <div className="px-4 pb-4 text-[14px] leading-6 text-[#D5E8F8]">{children}</div> : null}
    </div>
  );
}

export function fieldClass() {
  return "mt-1.5 h-12 w-full rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-4 text-[15px] text-white outline-none placeholder:text-[#9EC4E4] focus:border-[#3EC6FF]";
}

export function StatusPill({ label, tone }: { label: string; tone: "blue" | "green" | "pink" | "amber" }) {
  const toneClass =
    tone === "green"
      ? "bg-[#1E8A4A] text-white"
      : tone === "pink"
        ? "bg-[#C46B86] text-white"
        : tone === "amber"
          ? "bg-[#C9A15B] text-[#1A1204]"
          : "bg-[#1A56F0] text-white";
  return <span className={`inline-flex h-8 items-center rounded-full px-3 text-[13px] font-semibold ${toneClass}`}>{label}</span>;
}
