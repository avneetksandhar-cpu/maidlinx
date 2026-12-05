"use client";

import { useEffect, useState } from "react";

export const PREVIEW_NOTICE = "Preview only. Bookings and payments are not live.";

export const BOOKING_BLOCKER =
  "Live card payments are not turned on. Choosing an experience does not verify a Wingman or charge a card.";

function useStripeLive(): boolean | null {
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/stripe/status")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { configured?: boolean; mode?: string } | null) => {
        if (cancelled) return;
        setLive(payload?.configured === true && payload.mode === "live");
      })
      .catch(() => {
        if (!cancelled) setLive(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return live;
}

/** Shown only when Stripe is not in live mode (Preview / misconfig). Hidden on Production LIVE. */
export function BookingBlocker({ className = "" }: { className?: string }) {
  const live = useStripeLive();
  if (live !== false) return null;
  return (
    <p role="status" className={`rounded-xl border border-black/10 bg-[#F4F1EB] px-3 py-2 text-center text-sm leading-5 text-[#070B14] ${className}`}>
      {BOOKING_BLOCKER}
    </p>
  );
}

/** Shown only when Stripe is not in live mode. Hidden on Production LIVE. */
export function PreviewNotice() {
  const live = useStripeLive();
  if (live !== false) return null;
  return (
    <p role="status" className="mx-4 mt-3 rounded-xl border border-black/10 bg-[#F4F1EB] px-3 py-2 text-center text-sm leading-5 text-[#070B14]">
      {PREVIEW_NOTICE}
    </p>
  );
}
