"use client";

import { WingmanMark } from "@/components/brand/WingmanMark";
import { NightNav } from "@/features/tonight/NightNav";
import type { PublicEvent } from "@/lib/marketplace/queries";
import { Heart, Menu } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

const genres = ["All", "House", "Hip Hop", "Latin"] as const;

function miamiToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
}

function matchesGenre(event: PublicEvent, genre: (typeof genres)[number]) {
  if (genre === "All") return true;
  const text = `${event.musicGenre ?? ""} ${event.name} ${event.category} ${event.eventType ?? ""}`.toLowerCase();
  if (genre === "Hip Hop") return /hip|rap|r&b|open format/.test(text);
  if (genre === "House") return /house|electronic|techno|dance/.test(text);
  return /latin|reggaeton|salsa|bachata/.test(text);
}

export function MarketplaceHome({ initialEvents }: { initialEvents: PublicEvent[] }) {
  const [when, setWhen] = useState<"now" | "today">("today");
  const [genre, setGenre] = useState<(typeof genres)[number]>("All");
  const [saved, setSaved] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const today = miamiToday();

  const visible = useMemo(() => {
    return initialEvents.filter((event) => {
      if (when === "now" && event.localDate !== today) return false;
      if (when === "today" && event.localDate < today) return false;
      return matchesGenre(event, genre);
    });
  }, [initialEvents, when, genre, today]);

  return (
    <main className="min-h-screen bg-[#050507] pb-24 text-white">
      <header className="sticky top-0 z-20 flex items-center justify-between bg-[#050507]/90 px-5 py-4 backdrop-blur">
        <Link href="/discover" className="flex items-center gap-2" aria-label="Discover">
          <WingmanMark size={32} priority />
          <span className="text-[12px] font-semibold tracking-[0.22em]">WINGMAN</span>
        </Link>
        <button type="button" aria-label="Menu" onClick={() => setMenu(true)} className="text-white">
          <Menu size={22} />
        </button>
      </header>

      <div className="px-5">
        <p className="text-sm text-white/80">Miami</p>
        <div className="mt-4 flex gap-3">
          <FilterPill active={when === "now"} onClick={() => setWhen("now")}>
            Happening Now
          </FilterPill>
          <FilterPill active={when === "today"} onClick={() => setWhen("today")}>
            Happening Today
          </FilterPill>
        </div>
        <div className="mt-5 flex gap-5 overflow-x-auto pb-2 text-[13px] tracking-[0.12em]">
          {genres.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setGenre(item)}
              className={genre === item ? "text-[#ff2478]" : "text-[#8f8f98]"}
            >
              {item.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <section className="mt-2">
        {visible.length === 0 ? (
          <p className="px-5 py-10 text-sm text-[#8f8f98]">Nothing in this list right now.</p>
        ) : null}
        {visible.map((event) => {
          const photo = event.imageUrl ? { src: event.imageUrl, alt: event.name, credit: event.imageAttribution } : null;
          const kept = saved.includes(event.id);
          return (
            <article key={event.id} className="relative border-t border-white/10">
              <Link href={`/events/${event.id}`} className="block">
                {photo ? (
                  <img src={photo.src} alt={photo.alt} className="h-56 w-full object-cover" />
                ) : (
                  <div className="flex h-56 items-end bg-[#111115] px-5 py-4 text-sm text-[#8f8f98]">No venue photo on file</div>
                )}
                <div className="flex items-start justify-between gap-4 px-5 py-4">
                  <div>
                    <h2 className="text-2xl font-medium tracking-[-0.03em]">{event.venueName || event.name}</h2>
                    <p className="mt-1 text-sm text-[#8f8f98]">
                      {event.category || "Miami"} · {event.neighborhood || event.area || "Miami"}
                    </p>
                    <p className="mt-1 text-sm text-white/80">{event.musicGenre || event.name}</p>
                    <p className="mt-3 text-sm text-white/70">
                      {event.localDate === today ? "Tonight" : event.localDate} · {event.localTimeText}
                    </p>
                    {photo?.credit ? <p className="mt-2 font-mono text-[9px] text-white/30">{photo.credit}</p> : null}
                  </div>
                </div>
              </Link>
              <button
                type="button"
                aria-label={kept ? "Saved" : "Save"}
                onClick={() => setSaved((current) => (current.includes(event.id) ? current.filter((id) => id !== event.id) : [...current, event.id]))}
                className={`absolute right-5 top-4 ${kept ? "text-[#ff2478]" : "text-white"}`}
              >
                <Heart size={22} fill={kept ? "currentColor" : "none"} />
              </button>
            </article>
          );
        })}
      </section>
      <NightNav />
      {menu ? (
        <div className="fixed inset-0 z-40 bg-black/60" onClick={() => setMenu(false)}>
          <div className="absolute right-0 top-0 h-full w-64 bg-[#111115] p-6" onClick={(event) => event.stopPropagation()}>
            <button type="button" onClick={() => setMenu(false)} className="text-sm text-white/50">
              Close
            </button>
            <div className="mt-8 flex flex-col gap-4 text-lg">
              <Link href="/auth">Sign in</Link>
              <Link href="/auth?mode=signup">Create account</Link>
              <Link href="/cart">Cart</Link>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function FilterPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-4 py-2 text-sm ${active ? "bg-[#ff2478] text-white" : "bg-[#111115] text-white/70"}`}
    >
      {children}
    </button>
  );
}
