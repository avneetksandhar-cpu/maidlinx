"use client";

import { CustomerNav } from "@/components/layout/CustomerNav";
import { PhotoFallback, type PhotoTone } from "@/components/ui/PhotoFallback";
import { customerPlaceCategoryLabel, toCustomerExploreCategory, type PlaceCategory } from "@/lib/places/catalog";
import { formatNightTime } from "@/lib/places/night-time";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Place = {
  id: string;
  name: string;
  category: PlaceCategory;
  neighborhood: string | null;
  officialUrl: string | null;
  heroImage: string | null;
  description: string | null;
  contentStatus: string;
  disclaimer: string;
};

type Night = { id: string; name: string; date: string; time: string };

export default function PlacePage() {
  const router = useRouter();
  const params = useParams();
  const slug = String(params.slug ?? "");
  const [place, setPlace] = useState<Place | null>(null);
  const [nights, setNights] = useState<Night[]>([]);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);

  async function loadPlace(background: boolean) {
    try {
      const response = await fetch(`/api/places/${encodeURIComponent(slug)}`, { cache: "no-store" });
      if (response.status === 404) {
        setPlace(null);
        setNights([]);
        setMissing(true);
        return;
      }
      if (!response.ok) throw new Error("load");
      const payload = (await response.json()) as { place?: Place; nights?: Night[] };
      if (payload.place) {
        setPlace(payload.place);
        setNights(payload.nights ?? []);
        setMissing(false);
        setFailed(false);
      }
    } catch (error) {
      console.error(error);
      if (!background) setFailed(true);
    }
  }

  useEffect(() => {
    void loadPlace(false);
  }, [slug]);

  useLiveCatalog(() => {
    void loadPlace(true);
  });

  if (failed) {
    return (
      <main className="min-h-dvh bg-[#09090D] px-4 py-16 text-white">
        <p className="text-sm text-white/70">Something went wrong.</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-4 h-11 rounded-full bg-white px-5 text-sm font-semibold text-[#09090D]">Try Again</button>
      </main>
    );
  }
  if (!place && !missing) {
    return (
      <main className="min-h-dvh bg-[#09090D] text-white" aria-hidden>
        <div className="aspect-[4/3] animate-pulse bg-white/[0.06]" />
        <div className="mx-auto max-w-md px-4 pt-6">
          <div className="h-3 w-20 animate-pulse rounded bg-white/[0.06]" />
          <div className="mt-3 h-8 w-48 animate-pulse rounded bg-white/[0.06]" />
        </div>
      </main>
    );
  }
  if (!place) {
    return <main className="min-h-dvh bg-[#09090D] px-4 py-16 text-sm text-white/55">This place is not in the directory.</main>;
  }

  const verified = place.contentStatus === "VERIFIED";

function formatNightDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

  const mapped = toCustomerExploreCategory(place.category);
  const tone: PhotoTone = mapped === "dining" || mapped === "yacht" || mapped === "nightlife" ? mapped : "event";

  return (
    <main className="min-h-dvh overflow-x-hidden bg-[#09090D] pb-28 text-white">
      <section className="relative aspect-[4/3] w-full overflow-hidden bg-[#111115]">
        <PhotoFallback src={place.heroImage} alt={place.name} label={place.name} tone={tone} />
        <button type="button" onClick={() => router.push("/discover")} className="absolute left-4 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex h-11 w-11 items-center justify-center rounded-full bg-[#09090D]" aria-label="Back">
          <ArrowLeft size={18} className="pointer-events-none" />
        </button>
      </section>
      <section className="mx-auto max-w-md px-4 pt-5">
        <p className="text-[11px] font-semibold tracking-[0.16em] text-[#FF6FA6]">{customerPlaceCategoryLabel(place.category)}</p>
        <h1 className="mt-1 break-words text-[32px] font-semibold leading-tight tracking-[-0.04em]">{place.name}</h1>
        <p className="mt-2 text-sm text-white/55">{verified && place.neighborhood ? place.neighborhood : "Miami"}</p>
        {verified && place.description ? <p className="mt-4 text-sm leading-6 text-white/75">{place.description}</p> : null}
        {nights.length > 0 ? (
          <div className="mt-8">
            <h2 className="text-sm font-semibold tracking-[0.08em]">Upcoming</h2>
            <ul className="mt-3 space-y-2">
              {nights.map((night) => (
                <li key={night.id}>
                  <Link href={`/experience/${night.id}`} className="block rounded-2xl border border-white/10 bg-[#0D0D11] px-4 py-3">
                    <p className="font-semibold">{night.name}</p>
                    <p className="mt-1 text-xs text-white/45">{[formatNightDate(night.date), formatNightTime(night.time)].filter(Boolean).join(" · ")}</p>
                    <p className="mt-2 text-xs font-semibold text-[#FF6FA6]">View Details</p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {mapped ? (
          <Link href={`/experience/venue-${place.id}`} className="mt-6 flex h-12 items-center justify-center rounded-2xl bg-[#FF1478] text-sm font-semibold text-white">
            Book Now
          </Link>
        ) : nights.length === 0 ? (
          <div className="mt-8">
            <p className="text-sm font-semibold">Wingman experiences are not available yet.</p>
            <p className="mt-2 text-sm leading-6 text-white/55">This listing stays informational until a night is approved for booking.</p>
            <div className="mt-4">
              <Link href="/discover" className="flex h-12 items-center justify-center rounded-2xl border border-white/15 text-sm font-semibold">Back to Discover</Link>
            </div>
          </div>
        ) : null}
        {place.officialUrl ? (
          <a href={place.officialUrl} target="_blank" rel="noreferrer" className="mt-6 inline-flex h-11 items-center text-sm text-[#FF6FA6]">
            Official website
          </a>
        ) : null}
      </section>
      <CustomerNav />
    </main>
  );
}
