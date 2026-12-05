"use client";

import { PhotoFallback, type PhotoTone } from "@/components/ui/PhotoFallback";
import { safeCardImageSrc } from "@/lib/photos/listing";
import { useState } from "react";

/** Shows this listing's own photo, then the branded mark. Never substitutes stock or another photo. */
export function ListingImage({
  sources,
  alt,
  label,
  hideLabel = false,
  tone = "event",
  focus,
  onMissing,
}: {
  sources: Array<string | null | undefined>;
  alt: string;
  label?: string;
  hideLabel?: boolean;
  tone?: PhotoTone;
  focus?: string;
  onMissing?: () => void;
}) {
  const list = sources.map((src) => safeCardImageSrc(src)).filter((src): src is string => Boolean(src));
  const signature = list.join("\n");
  const [advance, setAdvance] = useState({ signature, index: 0 });
  const index = advance.signature === signature ? advance.index : 0;
  const current = list[index] ?? null;
  return (
    <PhotoFallback
      src={current}
      alt={alt}
      label={label}
      hideLabel={hideLabel}
      tone={tone}
      focus={focus}
      onUnavailable={() => {
        const canAdvance = index + 1 < list.length;
        if (canAdvance) setAdvance({ signature, index: index + 1 });
        else onMissing?.();
      }}
    />
  );
}
