"use client";

import { PhotoFallback } from "@/components/ui/PhotoFallback";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import Link from "next/link";
import { useState } from "react";

export type PublicWingmanProfile = {
  id: string;
  displayName: string;
  photoUrl: string | null;
  areas: string[];
  specialties: string[];
  languages: string[];
  biography: string;
  verified: boolean;
};

export function PublicWingman({ initial }: { initial: PublicWingmanProfile }) {
  const [profile, setProfile] = useState(initial);

  useLiveCatalog(() => {
    void fetch(`/api/wingmen/${initial.id}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: {
        displayName?: string;
        photoUrl?: string | null;
        areas?: string[];
        specialties?: string[];
        languages?: string[];
        biography?: string;
        verificationStatus?: string;
      } | null) => {
        if (!payload) return;
        setProfile({
          id: initial.id,
          displayName: String(payload.displayName ?? profile.displayName),
          photoUrl: payload.photoUrl ? String(payload.photoUrl) : null,
          areas: Array.isArray(payload.areas) ? payload.areas.map(String) : [],
          specialties: Array.isArray(payload.specialties) ? payload.specialties.map(String) : [],
          languages: Array.isArray(payload.languages) ? payload.languages.map(String) : [],
          biography: String(payload.biography ?? ""),
          verified: payload.verificationStatus === "verified",
        });
      })
      .catch(() => undefined);
  });

  const firstName = profile.displayName.split(" ")[0] || "Wingman";
  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col bg-[#070B14] text-[#F4F1EB]">
      <div className="relative h-[52dvh] min-h-64">
        <PhotoFallback src={profile.photoUrl} alt={firstName} focus="center" />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-8 pt-5">
        <p className="text-xs tracking-[0.16em] text-[#C8B38B]">{profile.verified ? "Verified" : "Wingman"}</p>
        <h1 className="mt-2 text-4xl font-medium">{firstName}</h1>
        <p className="mt-2 text-sm text-[#C8C0B4]">{profile.areas[0] || "Miami"}</p>
        {profile.languages.length > 0 ? <p className="mt-4 text-sm">{profile.languages.join(" · ")}</p> : null}
        {profile.specialties.length > 0 ? <p className="mt-2 text-sm text-[#C8C0B4]">{profile.specialties.join(" · ")}</p> : null}
        {profile.biography ? <p className="mt-4 text-sm leading-6 text-[#C8C0B4]">{profile.biography}</p> : null}
        <Link href={`/wingmen/${profile.id}/book`} className="mt-auto flex h-12 items-center justify-center bg-[#F4F1EB] text-sm font-semibold text-[#070B14]">
          Book This Wingman
        </Link>
      </div>
    </main>
  );
}
