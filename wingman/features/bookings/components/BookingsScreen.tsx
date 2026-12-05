"use client";

import { WingmanMark } from "@/components/brand/WingmanMark";
import { CustomerNav, CUSTOMER_PAGE_PADDING } from "@/components/layout/CustomerNav";
import { HomeMenuButton } from "@/components/layout/HomeMenu";
import { ListingImage } from "@/components/ui/ListingImage";
import {
  bookableLikedEvents,
  EventNightCard,
  fetchFavouriteLikes,
  MY_LIKES_TAB,
  toggleFavouriteEvent,
  type FavouriteLikeRow,
} from "@/features/bookings/likes";
import {
  BOOKING_TABS,
  bookingStatusBadge,
  bookingsMapHref,
  bucketBookings,
  experienceCategory,
  guestLabel,
  isAwaitingPayment,
  nightParts,
  priceLabel,
  type BookingTab,
  type CustomerBooking,
} from "@/features/bookings/model";
import Link from "next/link";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

type ScreenTab = BookingTab | typeof MY_LIKES_TAB;

const SCREEN_TABS: ReadonlyArray<{ id: ScreenTab; label: string }> = [
  ...BOOKING_TABS,
  { id: MY_LIKES_TAB, label: "My Likes" },
];

function initialTab(raw: string | null): ScreenTab {
  if (raw === MY_LIKES_TAB) return MY_LIKES_TAB;
  // Legacy ?tab=pending (old Requested/Pending filter) lands on Upcoming.
  if (raw === "past" || raw === "upcoming") return raw;
  return "upcoming";
}

const EMPTY: Record<ScreenTab, { title: string; body: string }> = {
  upcoming: { title: "No upcoming nights", body: "Confirmed nights show up here." },
  past: {
    title: "No past experiences",
    body: "Finished and cancelled nights stay here — status is never rewritten.",
  },
  likes: {
    title: "No likes yet",
    body: "Heart a venue or an event on Discover and it shows up here.",
  },
};

type FavoriteRow = FavouriteLikeRow;

export function BookingsScreen() {
  return (
    <Suspense fallback={<BookingsShellLoading />}>
      <BookingsScreenInner />
    </Suspense>
  );
}

function BookingsHeader() {
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] bg-[#09090D]/95 backdrop-blur-xl">
      <Link href="/discover" className="flex items-center gap-2" aria-label="Discover">
        <WingmanMark size={32} priority />
        <span className="text-[11px] font-semibold tracking-[0.22em]">WINGMAN</span>
      </Link>
      <HomeMenuButton className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]" />
    </header>
  );
}

function BookingsShellLoading() {
  return (
    <main
      className="mx-auto min-h-dvh w-full max-w-[430px] overflow-x-hidden bg-[#09090D] text-[#F6F1E7]"
      style={{ paddingBottom: CUSTOMER_PAGE_PADDING }}
    >
      <BookingsHeader />
      <EventSkeleton />
      <CustomerNav />
    </main>
  );
}

function BookingsScreenInner() {
  const router = useRouter();
  const search = useSearchParams();
  const [tab, setTab] = useState<ScreenTab>(() => initialTab(search.get("tab")));
  const [bookings, setBookings] = useState<CustomerBooking[]>([]);
  const [likes, setLikes] = useState<FavoriteRow[]>([]);
  const [ready, setReady] = useState(false);
  const [likesReady, setLikesReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [likesFailed, setLikesFailed] = useState(false);

  useEffect(() => {
    setTab(initialTab(search.get("tab")));
  }, [search]);

  function loadBookings() {
    void fetch("/api/account/bookings", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          router.replace("/auth?next=%2Fbookings");
          return null;
        }
        if (!response.ok) throw new Error("load");
        return response.json() as Promise<{ bookings?: CustomerBooking[] }>;
      })
      .then((payload) => {
        if (!payload) return;
        setBookings(payload.bookings ?? []);
        setReady(true);
        setFailed(false);
      })
      .catch(() => {
        setFailed(true);
        setReady(true);
      });
  }

  useEffect(() => {
    loadBookings();
  }, [router]);

  useLiveCatalog(() => {
    loadBookings();
  });

  useEffect(() => {
    void fetchFavouriteLikes()
      .then((result) => {
        if (!result.ok) {
          if (result.status === 401) return;
          throw new Error("likes");
        }
        // Server prunes unbookable; client filter is the safety net.
        setLikes(bookableLikedEvents(result.payload.rows ?? []));
        setLikesReady(true);
      })
      .catch(() => {
        setLikesFailed(true);
        setLikesReady(true);
      });
  }, []);

  const buckets = useMemo(() => bucketBookings(bookings), [bookings]);
  const bookingItems = tab === MY_LIKES_TAB ? [] : buckets[tab];
  const likeCount = likes.length;

  function selectTab(next: ScreenTab) {
    setTab(next);
    const url = next === "upcoming" ? "/bookings" : `/bookings?tab=${encodeURIComponent(next)}`;
    router.replace(url, { scroll: false });
  }

  async function unheart(id: string) {
    const result = await toggleFavouriteEvent(id);
    if (!result.ok) {
      if (result.status === 401) {
        router.replace("/auth?next=%2Fbookings%3Ftab%3Dlikes");
      }
      return;
    }
    if (!result.saved) {
      setLikes((current) => current.filter((row) => row.id !== id));
    }
  }

  function tabCount(id: ScreenTab): number {
    if (id === MY_LIKES_TAB) return likeCount;
    return buckets[id].length;
  }

  function tabReady(id: ScreenTab): boolean {
    return id === MY_LIKES_TAB ? likesReady : ready;
  }

  return (
    <main
      className="mx-auto min-h-dvh w-full max-w-[430px] overflow-x-hidden bg-[#09090D] text-[#F6F1E7]"
      style={{ paddingBottom: CUSTOMER_PAGE_PADDING }}
    >
      <BookingsHeader />

      <div className="px-4 pb-1 pt-4">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-[#FF6FA6]">MIAMI</p>
        <h1 className="mt-1 text-[32px] font-semibold leading-tight tracking-[-0.04em] text-[#F6F1E7]">My Bookings</h1>
        <p className="mt-2 text-sm leading-6 text-white/55">Your nights. Your experiences.</p>
      </div>

      <div
        className="wm-snap-x flex gap-2 overflow-x-auto px-4 py-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Booking status"
      >
        {SCREEN_TABS.map((item) => {
          const selected = tab === item.id;
          const count = tabCount(item.id);
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-pressed={selected}
              onClick={() => selectTab(item.id)}
              className={`h-11 shrink-0 rounded-full px-4 text-[13px] font-medium ${
                selected ? "bg-[#FF1478] text-white" : "bg-white/[0.06] text-white/70"
              }`}
            >
              {item.label}
              {tabReady(item.id) ? ` (${count})` : ""}
            </button>
          );
        })}
      </div>

      <section className="mt-4">
        {tab === MY_LIKES_TAB ? (
          <LikesPanel
            ready={likesReady}
            failed={likesFailed}
            likes={likes}
            empty={EMPTY.likes}
            onRetry={() => window.location.reload()}
            onUnheart={(id) => void unheart(id)}
          />
        ) : (
          <>
            {!ready ? <EventSkeleton /> : null}
            {ready && failed ? (
              <div className="px-4">
                <p className="text-sm text-white/70">Something went wrong.</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-3 h-11 rounded-full bg-white px-5 text-sm font-semibold text-[#09090D]"
                >
                  Try Again
                </button>
              </div>
            ) : null}
            {ready && !failed && bookingItems.length === 0 ? (
              <div className="px-4 py-6">
                <p className="text-sm font-semibold">{EMPTY[tab].title}</p>
                <p className="mt-2 text-sm leading-6 text-white/55">{EMPTY[tab].body}</p>
                {tab !== "past" ? (
                  <Link
                    href="/discover"
                    className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold tracking-[0.08em] text-[#F6F1E7]"
                  >
                    Discover nights
                  </Link>
                ) : null}
              </div>
            ) : null}
            {ready && !failed && bookingItems.length > 0 ? (
              <div className="space-y-4 px-4">
                {bookingItems.map((booking) => (
                  <BookingEventCard key={booking.id} booking={booking} />
                ))}
              </div>
            ) : null}
          </>
        )}
      </section>

      <CustomerNav />
    </main>
  );
}

function LikesPanel({
  ready,
  failed,
  likes,
  empty,
  onRetry,
  onUnheart,
}: {
  ready: boolean;
  failed: boolean;
  likes: FavoriteRow[];
  empty: { title: string; body: string };
  onRetry: () => void;
  onUnheart: (id: string) => void;
}) {
  if (!ready) return <EventSkeleton />;
  if (failed) {
    return (
      <div className="px-4">
        <p className="text-sm text-white/70">We couldn’t load your likes.</p>
        <button type="button" onClick={onRetry} className="mt-3 h-11 rounded-full bg-white px-5 text-sm font-semibold text-[#09090D]">
          Try Again
        </button>
      </div>
    );
  }
  if (likes.length === 0) {
    return (
      <div className="px-4 py-6">
        <p className="text-sm font-semibold">{empty.title}</p>
        <p className="mt-2 text-sm leading-6 text-white/55">{empty.body}</p>
        <Link
          href="/discover"
          className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold tracking-[0.08em] text-[#F6F1E7]"
        >
          Discover nights
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-4 px-4">
      {likes.map((row) =>
        row.card ? (
          <EventNightCard
            key={row.id}
            card={row.card}
            saved
            href={row.href}
            actionLabel={row.kind === "venue" ? "View Venue" : undefined}
            onSave={() => onUnheart(row.id)}
          />
        ) : null,
      )}
    </div>
  );
}

function EventSkeleton() {
  return (
    <div className="px-4" aria-hidden>
      <div className="h-56 animate-pulse rounded-2xl bg-white/[0.06]" />
      <div className="mt-3 h-4 w-40 animate-pulse rounded bg-white/[0.06]" />
      <div className="mt-2 h-3 w-24 animate-pulse rounded bg-white/[0.04]" />
      <div className="mt-4 h-56 animate-pulse rounded-2xl bg-white/[0.06]" />
    </div>
  );
}

function amountCopy(booking: CustomerBooking, needsPay: boolean): string | null {
  const price = priceLabel(booking);
  if (!price) return null;
  if (needsPay) return `${price.total} due`;
  if (booking.paymentStatus === "refunded" || booking.status === "refunded") return `${price.total} refunded`;
  if (
    booking.paymentStatus === "paid" ||
    ["paid", "confirmed", "wingman_assigned", "in_progress", "completed", "awaiting_wingman_assignment"].includes(
      booking.status,
    )
  ) {
    return `${price.total} paid`;
  }
  return price.total;
}

function BookingEventCard({ booking }: { booking: CustomerBooking }) {
  const when = nightParts(booking.startsAt);
  const needsPay = isAwaitingPayment(booking);
  const badge = bookingStatusBadge(booking);
  const category = experienceCategory(booking.catalogSlug, booking.bookingKind);
  const guests = guestLabel(booking.guestCount);
  const amount = amountCopy(booking, needsPay);
  const detailHref = `/booking/${encodeURIComponent(booking.id)}`;
  const place = [booking.venueName, booking.venueAddress || booking.area].filter(Boolean).join(" · ");
  const whenLine = when ? `${when.date} · ${when.time}` : "Date on the booking";
  const meta = [booking.venueName || place || null, whenLine].filter(Boolean).join(" · ");
  const photoSources = [booking.imageUrl];
  const mapHref = bookingsMapHref(booking);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");

  async function payNow() {
    if (paying) return;
    setPaying(true);
    setPayError("");
    try {
      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: booking.id }),
      });
      const payload = (await response.json()) as { url?: string; error?: string };
      if (payload.url) {
        window.location.href = payload.url;
        return;
      }
      setPayError(payload.error ?? "Payment is not available right now.");
    } catch {
      setPayError("Payment is not available right now.");
    } finally {
      setPaying(false);
    }
  }

  return (
    <article className="wm-scroll-card overflow-hidden rounded-2xl bg-[#0D0D11]">
      <div className="relative h-56 overflow-hidden bg-[#111115]">
        <Link href={detailHref} aria-label={booking.title} className="absolute inset-0 block">
          <ListingImage sources={photoSources} alt={booking.title} label={booking.title} hideLabel tone="event" />
        </Link>
        <span className="absolute left-3 top-3 text-[10px] font-semibold tracking-[0.16em] text-[#FF6FA6]">
          {(category || badge).toUpperCase()}
        </span>
        <span className="absolute right-3 top-3 rounded-full bg-[#09090D]/75 px-3 py-1.5 text-[10px] font-semibold text-[#F6F1E7]">
          {badge}
        </span>
      </div>
      <div className="px-4 pb-4 pt-3">
        <Link href={detailHref}>
          <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.03em] text-[#F6F1E7]">{booking.title}</h3>
          <p className="mt-1 text-sm text-[#C8C0B4]">{meta}</p>
        </Link>
        {place && booking.venueName ? (
          <p className="mt-2 text-[11px] leading-4 text-[#C8C0B4]">
            {[booking.venueAddress || booking.area, guests, amount].filter(Boolean).join(" · ")}
          </p>
        ) : (
          <p className="mt-2 text-[11px] leading-4 text-[#C8C0B4]">
            {[guests, amount].filter(Boolean).join(" · ") || null}
          </p>
        )}
        {booking.partySizeNote ? (
          <p className="mt-2 text-xs leading-5 text-[#FF6FA6]">{booking.partySizeNote}</p>
        ) : null}

        {needsPay ? (
          <>
            <button
              type="button"
              disabled={paying}
              onClick={() => void payNow()}
              className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold tracking-[0.08em] text-[#F6F1E7] disabled:opacity-50"
            >
              {paying ? "Opening checkout…" : "Pay Now"}
            </button>
            {payError ? <p className="mt-2 text-xs text-[#FF6FA6]">{payError}</p> : null}
            <Link
              href={detailHref}
              className="mt-2 flex h-12 w-full items-center justify-center rounded-xl border border-white/15 text-sm font-semibold text-[#F6F1E7]"
            >
              View Details
            </Link>
          </>
        ) : (
          <Link
            href={detailHref}
            className="mt-4 flex h-12 items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold tracking-[0.08em] text-[#F6F1E7]"
          >
            View Details
          </Link>
        )}
        {mapHref ? (
          <Link
            href={mapHref}
            className="mt-2 flex h-11 w-full items-center justify-center rounded-xl border border-[#FF4FA3]/40 text-sm font-semibold text-[#FF6FA6]"
          >
            View on Map
          </Link>
        ) : null}
      </div>
    </article>
  );
}
