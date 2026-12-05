"use client";

import { useKeyboardInset } from "@/components/ui/useKeyboardInset";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export const phoneInputClass =
  "h-12 w-full rounded-xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-[16px] text-white outline-none placeholder:text-[#9EC4E4] focus:border-[#3EC6FF]";

export const phoneCardClass = "rounded-2xl border border-[#7EC8FF]/35 bg-[#0B4C86]/75";

export const phonePrimaryClass = "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white";

export function PhonePage({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[920px] overflow-x-hidden bg-transparent text-white">
      {children}
    </div>
  );
}

export function PhoneTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 pt-4">
      <h1 className="min-w-0 text-[32px] font-bold leading-none tracking-[-0.03em]">{title}</h1>
      {action}
    </div>
  );
}

export function PhoneSearch({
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
    <div className="relative mt-4 px-4">
      <Search className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9EC4E4]" aria-hidden />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-12 w-full rounded-2xl border border-[#7EC8FF]/40 bg-[#0A3E72] pl-10 pr-3 text-[16px] text-white outline-none placeholder:text-[#9EC4E4] focus:border-[#3EC6FF]"
      />
    </div>
  );
}

export function PhoneChips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ key: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="mt-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label={label}>
      {options.map((option) => {
        const on = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.key)}
            className={`h-11 shrink-0 rounded-full px-3.5 text-[13px] font-semibold ${on ? "bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-white" : "border border-[#7EC8FF]/35 bg-[#082E58] text-white"}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function PhoneStatus({ tone, children }: { tone: "green" | "amber" | "red" | "muted"; children: ReactNode }) {
  const styles = {
    green: "bg-[#12351F] text-[#3DDC84]",
    amber: "bg-white/10 text-amber-200",
    red: "bg-[#C46B86]/25 text-[#F3B4C4]",
    muted: "bg-white/10 text-white/55",
  } as const;
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${styles[tone]}`}>{children}</span>;
}

export function PhoneNotice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  if (!children) return null;
  return (
    <p className={`mx-4 mt-3 rounded-xl px-3 py-2 text-sm ${tone === "error" ? "bg-[#C46B86]/20 text-[#F3B4C4]" : "text-[#B7D4EE]"}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

export function PhoneEmpty({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-4 mt-4 rounded-2xl border border-dashed border-[#7EC8FF]/35 px-4 py-8 text-center">
      <p className="text-[15px] font-medium">{title}</p>
      <p className="mt-1 text-sm text-[#B7D4EE]">{body}</p>
    </div>
  );
}

export function PhoneSheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useKeyboardInset();
  const [offset, setOffset] = useState(0);
  const drag = useRef<number | null>(null);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 lg:items-center" role="dialog" aria-modal="true" aria-labelledby="phone-sheet-title">
      <button type="button" className="absolute inset-0" aria-label="Close" onClick={onClose} />
      <div
        className="relative flex max-h-[min(92dvh,860px)] w-full max-w-[440px] flex-col rounded-t-[28px] border border-[#7EC8FF]/30 bg-[#082E58] lg:max-w-[480px] lg:rounded-[28px]"
        style={{ marginBottom: "var(--wm-keyboard, 0px)", transform: offset ? `translateY(${offset}px)` : undefined }}
      >
        <div
          className="flex justify-center pt-2.5"
          onPointerDown={(event) => {
            drag.current = event.clientY;
          }}
          onPointerMove={(event) => {
            if (drag.current == null) return;
            setOffset(Math.max(0, event.clientY - drag.current));
          }}
          onPointerUp={() => {
            if (offset > 90) onClose();
            setOffset(0);
            drag.current = null;
          }}
          onPointerCancel={() => {
            setOffset(0);
            drag.current = null;
          }}
        >
          <span className="h-1 w-10 rounded-full bg-white/25" aria-hidden />
        </div>
        <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-2">
          <h2 id="phone-sheet-title" className="text-[22px] font-semibold tracking-[-0.03em]">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full text-white/70">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4">{children}</div>
        {footer ? (
          <div className="shrink-0 border-t border-[#7EC8FF]/20 bg-[#073B68] px-4 pt-3" style={{ paddingBottom: "max(0.85rem, env(safe-area-inset-bottom))" }}>
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function PhoneSaveButton({
  children,
  disabled,
  type = "button",
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="h-12 w-full rounded-xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[16px] font-semibold text-white disabled:opacity-50"
    >
      {children}
    </button>
  );
}
