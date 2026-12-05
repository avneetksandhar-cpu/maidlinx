"use client";

import { NightNav } from "@/features/tonight/NightNav";
import type { PublicEvent } from "@/lib/marketplace/queries";
import { ChevronRight, MapPin, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

const categories = ["Tonight", "Clubs", "Lounges", "Restaurants", "Events", "After-hours"] as const;

function matchesCategory(event: PublicEvent, category: (typeof categories)[number]) {
  const text = `${event.category} ${event.name} ${event.eventType ?? ""} ${event.venueName}`.toLowerCase();
  if (category === "Clubs") return /club|nightclub/.test(text);
  if (category === "Lounges") return /lounge/.test(text);
  if (category === "Restaurants") return /dinner|restaurant|food/.test(text);
  if (category === "After-hours") return /after|late|club|night/.test(text);
  return true;
}

export function DiscoverBoard() {
  const [category, setCategory] = useState<(typeof categories)[number]>("Tonight");
  const [search, setSearch] = useState("");
  const [saved, setSaved] = useState<string[]>([]);
  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/events?when=all&sort=relevance")
      .then((response) => response.json())
      .then((payload: { events?: PublicEvent[] }) => {
        if (!cancelled) setEvents(payload.events ?? []);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
    return events.filter((event) => {
      if (category === "Tonight" && event.localDate !== today) return false;
      if (!matchesCategory(event, category)) return false;
      const text = `${event.name} ${event.venueName} ${event.neighborhood} ${event.category}`.toLowerCase();
      return text.includes(search.toLowerCase());
    });
  }, [events, category, search]);

  return (
    <main className="min-h-screen bg-[#05070b] pb-28 text-[#f4f1eb]">
      <header className="border-b border-[#1d2430]">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-5">
          <Link href="/" className="text-[12px] font-semibold tracking-[0.24em]">WINGMAN</Link>
          <Link href="/profile" className="font-mono text-[10px] tracking-[0.16em] text-[#7b8290]">
            YOU
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-5 pt-8">
        <p className="text-xs uppercase tracking-[0.22em] text-white/35">Miami</p>
        <h1 className="mt-3 text-4xl font-normal tracking-[-0.045em] md:text-5xl">Where should we go?</h1>
        <p className="mt-3 max-w-xl text-white/45">Listings on the board. Saving one starts a request. It does not book the venue.</p>

        <div className="mt-8 border-b border-[#1d2430] pb-3">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search Miami"
            className="w-full bg-transparent text-sm outline-none placeholder:text-[#7b8290]"
          />
        </div>

        <div className="mt-5 flex gap-5 overflow-x-auto pb-2">
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={`shrink-0 font-mono text-[10px] tracking-[0.14em] ${category === item ? "text-[#11c8ff]" : "text-[#7b8290]"}`}
            >
              {item.toUpperCase()}
            </button>
          ))}
        </div>

        <section className="mt-10 border-t border-[#1d2430] pt-8">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#7b8290]">START HERE</p>
          <h2 className="mt-4 max-w-xl text-3xl font-normal tracking-[-0.04em]">Tell us the night. We’ll figure out where it should go.</h2>
          <Link href="/request" className="mt-6 inline-flex text-sm">
            Start planning →
          </Link>
        </section>

        <section className="mt-10">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-white/30">On the board</p>
              <h2 className="mt-2 text-2xl font-medium">{category === "Tonight" ? "Tonight in Miami" : category}</h2>
            </div>
            <span className="text-xs text-white/30">{loaded ? `${visible.length} listings` : "Loading"}</span>
          </div>

          {loaded && visible.length === 0 ? (
            <p className="mt-6 text-white/45">Nothing in this list right now.</p>
          ) : null}

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {visible.map((event) => {
              const kept = saved.includes(event.id);
              const venue = event.imageUrl
                ? { src: event.imageUrl, alt: event.name, credit: event.imageAttribution }
                : null;
              return (
                <article key={event.id} className="border-t border-[#1d2430] py-6">
                  {venue ? (
                    <figure className="mb-4">
                      <img src={venue.src} alt={venue.alt} className="h-44 w-full object-cover" />
                      {venue.credit ? (
                        <figcaption className="mt-2 font-mono text-[9px] tracking-[0.08em] text-white/30">{venue.credit}</figcaption>
                      ) : null}
                    </figure>
                  ) : null}
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs uppercase tracking-[0.14em] text-white/25">{event.category}</p>
                      <h3 className="mt-2 text-xl font-medium">{event.name}</h3>
                    </div>
                    <button
                      type="button"
                      aria-label={kept ? "Saved" : "Save"}
                      onClick={() => setSaved((current) => (current.includes(event.id) ? current.filter((id) => id !== event.id) : [...current, event.id]))}
                      className={`flex h-10 w-10 items-center justify-center rounded-full border ${kept ? "border-[#FF1478] bg-[#FF1478] text-white" : "border-white/10 text-white/50"}`}
                    >
                      <Plus size={17} className={kept ? "rotate-45" : ""} />
                    </button>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2 text-xs text-white/35">
                    <span className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5">
                      <MapPin size={12} />
                      {event.neighborhood || event.area}
                    </span>
                    <span className="rounded-full border border-white/10 px-3 py-1.5">
                      {event.localTimeText}
                    </span>
                  </div>
                  <p className="mt-4 text-sm leading-6 text-white/45">{event.venueName}</p>
                  <Link
                    href={`/request/group?vibe=${encodeURIComponent(/dinner|restaurant/i.test(event.category) ? "dinner" : "nightlife")}&note=${encodeURIComponent(event.name)}`}
                    className="mt-6 flex items-center justify-between border-t border-white/10 pt-4 text-sm font-medium"
                  >
                    Build a night around this
                    <ChevronRight size={16} />
                  </Link>
                </article>
              );
            })}
          </div>
        </section>
      </div>
      <NightNav />
    </main>
  );
}
