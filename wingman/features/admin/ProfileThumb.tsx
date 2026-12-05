"use client";

import { useEffect, useState } from "react";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

/** Circular saved photo, or a neutral initial when that profile has none. */
export function ProfileThumb({
  name,
  photoUrl,
  profileId,
  size = 40,
}: {
  name: string;
  photoUrl?: string | null;
  profileId?: string | null;
  size?: number;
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
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#E7E9EE] font-semibold text-[#5C6570]"
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.32)) }}
    >
      {show ? (
        <img src={photoUrl!} alt="" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden>{initials(name)}</span>
      )}
    </span>
  );
}
