"use client";

import { ListingImage } from "@/components/ui/ListingImage";
import { Heart } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export type EventNightCardModel = {
  id: string;
  title: string;
  venue: string;
  when: string;
  kind: string;
  admission: string | null;
  /** In-person 21+ / government photo ID notice shown on Discover & My Likes cards. */
  idNotice?: string | null;
  images: string[];
  image: string | null;
  customerStatus: string;
  canBook?: boolean;
  ticketUrl?: string | null;
  priceText?: string | null;
};

/** Discover / My Likes photo card. Heart sits top-right on the photo. */
function CardLink({
  href,
  external,
  className,
  ariaLabel,
  children,
}: {
  href: string;
  external: boolean;
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className} aria-label={ariaLabel}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className} aria-label={ariaLabel}>
      {children}
    </Link>
  );
}

export function EventNightCard({
  card,
  saved,
  onSave,
  href: hrefOverride,
  actionLabel,
}: {
  card: EventNightCardModel;
  saved: boolean;
  onSave: () => void;
  /** Existing venue or event page. Falls back to the card's own booking link. */
  href?: string;
  actionLabel?: string;
}) {
  const unavailable = card.customerStatus === "Sold Out" || card.customerStatus === "Unavailable";
  const ticketHref = card.ticketUrl && /^https?:\/\//i.test(card.ticketUrl) ? card.ticketUrl : null;
  const href = hrefOverride || (card.canBook ? `/experience/${card.id}` : ticketHref ? ticketHref : `/events/${card.id}`);
  const external = /^https?:\/\//i.test(href);
  const venueCard = card.kind === "Venue" || href.startsWith("/place/");
  const action =
    actionLabel ??
    (venueCard ? "View Venue" : card.canBook ? "Book This Night" : ticketHref && !hrefOverride ? "Official Tickets" : "View Event");
  return (
    <article className="wm-scroll-card overflow-hidden rounded-2xl bg-[#0D0D11]">
      <div className="relative h-56 overflow-hidden bg-[#111115]">
        <CardLink href={href} external={external} ariaLabel={card.title} className="absolute inset-0 block">
          <ListingImage
            sources={card.images.length ? card.images : [card.image]}
            alt={card.title}
            label={card.title}
            tone="event"
          />
        </CardLink>
        <span className="absolute left-3 top-3 text-[10px] font-semibold tracking-[0.16em] text-[#FF6FA6]">{card.kind.toUpperCase()}</span>
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onSave();
          }}
          className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#09090D]/75"
          aria-label={saved ? (venueCard ? "Remove saved venue" : "Remove saved event") : venueCard ? "Save venue" : "Save event"}
          aria-pressed={saved}
        >
          <Heart size={18} className={saved ? "fill-[#FF1478] text-[#FF1478]" : "text-[#F6F1E7]"} />
        </button>
      </div>
      <div className="px-4 pb-4 pt-3">
        <CardLink href={href} external={external}>
          <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.03em] text-[#F6F1E7]">{card.title}</h3>
          <p className="mt-1 text-sm text-[#C8C0B4]">{[card.venue, card.when].filter(Boolean).join(" · ")}</p>
        </CardLink>
        {card.priceText ? <p className="mt-2 text-[11px] leading-4 text-[#C8C0B4]">{card.priceText}</p> : null}
        {card.admission ? <p className="mt-2 text-[11px] leading-4 text-[#C8C0B4]">{card.admission}</p> : null}
        {card.idNotice ? <p className="mt-2 text-[11px] leading-4 text-[#C8C0B4]">{card.idNotice}</p> : null}
        {unavailable ? (
          <p className="mt-4 flex h-12 items-center justify-center rounded-xl border border-white/15 text-sm font-semibold text-white/45">
            {card.customerStatus === "Sold Out" ? "Sold Out" : "Unavailable"}
          </p>
        ) : (
          <CardLink href={href} external={external} className="mt-4 flex h-12 items-center justify-center rounded-xl bg-[#FF1478] text-sm font-semibold tracking-[0.08em] text-[#F6F1E7]">
            {action}
          </CardLink>
        )}
      </div>
    </article>
  );
}
