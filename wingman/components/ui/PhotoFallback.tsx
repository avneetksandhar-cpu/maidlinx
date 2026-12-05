"use client";

import { isAtmosphereSrc } from "@/lib/photos/atmosphere";
import { safeCardImageSrc } from "@/lib/photos/listing";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

const ART = {
  event: "bg-[radial-gradient(80%_55%_at_100%_0%,rgba(20,103,176,0.28),transparent_56%),linear-gradient(165deg,#101820_0%,#070B12_70%)]",
  nightlife: "bg-[radial-gradient(80%_55%_at_100%_0%,rgba(20,103,176,0.32),transparent_56%),linear-gradient(165deg,#0d1622_0%,#070B12_70%)]",
  dining: "bg-[radial-gradient(80%_55%_at_100%_0%,rgba(90,122,154,0.28),transparent_56%),linear-gradient(165deg,#12161c_0%,#070B12_70%)]",
  rooftops: "bg-[radial-gradient(80%_55%_at_100%_0%,rgba(70,110,150,0.28),transparent_56%),linear-gradient(165deg,#10161e_0%,#070B12_70%)]",
  beach_clubs: "bg-[radial-gradient(80%_55%_at_100%_0%,rgba(60,120,160,0.26),transparent_56%),linear-gradient(165deg,#0e161c_0%,#070B12_70%)]",
  yacht: "bg-[radial-gradient(80%_55%_at_100%_0%,rgba(20,103,176,0.34),transparent_56%),linear-gradient(165deg,#0c1420_0%,#070B12_70%)]",
} as const;

export type PhotoTone = keyof typeof ART;

export function PhotoFallback({
  src,
  alt,
  label,
  focus = "center 18%",
  tone = "event",
  hideLabel = false,
  allowAtmosphere = false,
  eager = false,
  onUnavailable,
}: {
  src: string | null;
  alt: string;
  label?: string;
  focus?: string;
  tone?: PhotoTone;
  hideLabel?: boolean;
  /** Local licensed atmosphere file, used only when this card has no event or venue photo. */
  allowAtmosphere?: boolean;
  /** Load immediately. Compact Discover and Map cards sit above the fold. */
  eager?: boolean;
  onUnavailable?: () => void;
}) {
  const displaySrc = safeCardImageSrc(src) ?? (allowAtmosphere && isAtmosphereSrc(src) ? String(src).split("?")[0] : null);
  return (
    <ResolvedPhoto
      key={displaySrc ?? "fallback"}
      src={displaySrc}
      alt={alt}
      label={label}
      focus={focus}
      tone={tone}
      hideLabel={hideLabel}
      eager={eager}
      onUnavailable={onUnavailable}
    />
  );
}

function ResolvedPhoto({
  src,
  alt,
  label,
  focus,
  tone,
  hideLabel,
  eager,
  onUnavailable,
}: {
  src: string | null;
  alt: string;
  label?: string;
  focus: string;
  tone: PhotoTone;
  hideLabel: boolean;
  eager: boolean;
  onUnavailable?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  // One quiet retry before giving up: a single dropped request must not permanently
  // turn a valid official photo into the branded fallback (or advance to another photo).
  const [attempt, setAttempt] = useState(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useRef(onUnavailable);
  notify.current = onUnavailable;

  useEffect(
    () => () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    },
    [],
  );

  const onImageError = () => {
    if (attempt < 1) {
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(() => setAttempt((value) => value + 1), 1200);
      return;
    }
    setFailed(true);
  };

  useEffect(() => {
    // Only advance/fallback when there is no usable src, or the browser reported a hard error.
    // Do not time out lazy images below the fold — that wiped legitimate Ticketmaster art on prod.
    if (src && !failed) return;
    notify.current?.();
  }, [src, failed]);

  const branded = (
    <div className={`pointer-events-none absolute inset-0 flex flex-col items-start gap-3 p-4 ${ART[tone]}`}>
      <Image src="/wingmanlogopng.png" alt="" width={28} height={28} className="opacity-90" />
      {hideLabel ? (
        <span className="sr-only">{label || alt}</span>
      ) : (
        <p className="max-w-[16rem] text-lg font-semibold leading-tight tracking-[-0.03em] text-[#F6F1E7]">{label || alt}</p>
      )}
    </div>
  );
  // While a real src is loading, use a quiet plane — not the logo mark — so cards do not appear to swap photos.
  const underlay = src && !failed ? <div className={`pointer-events-none absolute inset-0 ${ART[tone]}`} aria-hidden /> : branded;

  if (!src || failed) return branded;

  const rejectTracker = (image: EventTarget | null) => {
    if (!(image instanceof HTMLImageElement)) return;
    if (image.naturalWidth > 0 && image.naturalWidth < 2) setFailed(true);
  };

  if (src.startsWith("/")) {
    // /photos is rewritten to the asset API. The image optimizer looks for a static file and 404s.
    const databasePhoto = src.startsWith("/photos/");
    return (
      <>
        {underlay}
        <Image
          key={attempt}
          src={src}
          alt={alt}
          fill
          unoptimized={databasePhoto}
          sizes="(max-width: 430px) 100vw, 430px"
          priority={eager}
          className="wm-photo pointer-events-none object-cover opacity-100"
          style={{ objectPosition: focus }}
          onLoad={(event) => rejectTracker(event.currentTarget)}
          onLoadingComplete={(image) => rejectTracker(image)}
          onError={onImageError}
        />
      </>
    );
  }

  return (
    <>
      {underlay}
      {/* Ticketmaster event art is already hosted on an authorized image host. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={attempt}
        src={src}
        alt={alt}
        decoding="async"
        referrerPolicy="no-referrer-when-downgrade"
        loading={eager ? "eager" : "lazy"}
        className="wm-photo pointer-events-none absolute inset-0 h-full w-full object-cover opacity-100"
        style={{ objectPosition: focus, objectFit: "cover" }}
        onLoad={(event) => rejectTracker(event.currentTarget)}
        onError={onImageError}
      />
    </>
  );
}
