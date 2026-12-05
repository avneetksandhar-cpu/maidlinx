"use client";

import { addCartItem, newCartItemId } from "@/lib/cart/store";
import { ArrowLeft } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Offer = {
  id: string;
  tablePackageName: string | null;
  maxGroupSize: number | null;
  minimumSpendCents: number | null;
  serviceFeeCents: number | null;
  taxesAndFeesCents: number | null;
};

export default function TableSelectPage() {
  const router = useRouter();
  const params = useParams();
  const id = String(params.id ?? "");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [venue, setVenue] = useState("Miami");
  useEffect(() => {
    void fetch(`/api/events/${id}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { event?: { venueName?: string }; offers?: Offer[] } | null) => {
        setVenue(String(payload?.event?.venueName ?? "Miami"));
        setOffers(payload?.offers ?? []);
      })
      .catch(() => setOffers([]))
      .finally(() => setLoaded(true));
  }, [id]);

  function add(offer: Offer) {
    const guests = Math.max(1, Number(offer.maxGroupSize ?? 1));
    addCartItem({
      id: newCartItemId(),
      kind: "vip_table",
      eventId: id,
      offerId: offer.id,
      guestCount: guests,
      quantity: 1,
      experienceName: offer.tablePackageName || "VIP Table",
      venueName: venue,
    });
    router.push(`/experience/${id}/package/added`);
  }

  return (
    <main className="min-h-screen bg-[#09090D] px-4 pb-28 pt-6 text-white">
      <button type="button" onClick={() => router.push(`/experience/${id}`)} className="flex min-h-11 items-center gap-2 text-sm text-white/60">
        <ArrowLeft size={16} className="pointer-events-none" />
        Back
      </button>
      <h1 className="mt-6 text-2xl font-semibold">VIP Table</h1>
      <p className="mt-2 text-sm leading-6 text-white/55">
        A table is a separate purchase. It is added only when an admin has priced one for this night. You do not choose a Wingman.
      </p>
      {!loaded ? <p className="mt-8 text-sm text-white/45">Loading</p> : null}
      {loaded && offers.length === 0 ? (
        <p className="mt-8 text-sm leading-6 text-white/55">No VIP table is priced for this night.</p>
      ) : null}
      <div className="mt-6 space-y-3">
        {offers.map((offer) => {
          const total = Number(offer.minimumSpendCents ?? 0) + Number(offer.serviceFeeCents ?? 0) + Number(offer.taxesAndFeesCents ?? 0);
          return (
            <button key={offer.id} type="button" onClick={() => add(offer)} className="w-full rounded-xl border border-white/10 p-4 text-left">
              <p className="font-semibold">{offer.tablePackageName || "VIP Table"}</p>
              <p className="mt-1 text-sm text-white/70">{total > 0 ? dollars(total) : "Price missing"}</p>
            </button>
          );
        })}
      </div>
    </main>
  );
}

function dollars(cents: number) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 === 0 ? 0 : 2 });
}
