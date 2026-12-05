"use client";

import { copyProductionBookNow } from "@/features/admin/copy-book-now";
import { useRef, useState, type ReactNode } from "react";

function BookNowCopyFeedback({ copied, manualUrl }: { copied: boolean; manualUrl: string }) {
  const fieldRef = useRef<HTMLInputElement>(null);

  if (copied) {
    return (
      <p className="text-[13px] text-emerald-200" role="status" data-copy-status="copied">
        Copied
      </p>
    );
  }

  if (!manualUrl) return null;

  function selectLink() {
    const field = fieldRef.current;
    if (!field) return;
    field.focus();
    field.select();
  }

  return (
    <div className="space-y-2" data-copy-fallback>
      <input
        ref={fieldRef}
        readOnly
        value={manualUrl}
        aria-label="Book Now link"
        data-book-now-url
        onFocus={(event) => event.currentTarget.select()}
        className="h-11 w-full rounded-xl border border-white/15 bg-[#090f1c] px-3 text-[12px] text-white"
      />
      <button
        type="button"
        data-manual-copy
        onClick={selectLink}
        className="h-11 w-full rounded-xl border border-white/15 text-[13px] font-semibold"
      >
        Copy manually
      </button>
    </div>
  );
}

export function CopyBookNowRow({
  eventId,
  copyClassName,
  duplicate,
}: {
  eventId: string;
  copyClassName: string;
  duplicate: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState("");

  async function copyBookNow() {
    const result = await copyProductionBookNow(eventId);
    if (result.copied) {
      setCopied(true);
      setManualUrl("");
    } else {
      setCopied(false);
      setManualUrl(result.url);
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" data-copy-book-now onClick={() => void copyBookNow()} className={copyClassName}>
          Copy Book Now
        </button>
        {duplicate}
      </div>
      <BookNowCopyFeedback copied={copied} manualUrl={manualUrl} />
    </div>
  );
}
