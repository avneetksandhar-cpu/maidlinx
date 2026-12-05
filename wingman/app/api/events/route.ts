import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/http";
import { loadDiscoverFeed } from "@/lib/marketplace/public-feed";
import { listPublicWingmen } from "@/lib/marketplace/service";
import type { PublicEventFilters } from "@/lib/events/types";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const filters: PublicEventFilters = {
      when: (url.searchParams.get("when") as PublicEventFilters["when"]) || "all",
      neighborhood: url.searchParams.get("neighborhood") || undefined,
      venue: url.searchParams.get("venue") || undefined,
      music: url.searchParams.get("music") || undefined,
      type: url.searchParams.get("type") || undefined,
      price: (url.searchParams.get("price") as PublicEventFilters["price"]) || undefined,
      sort: (url.searchParams.get("sort") as PublicEventFilters["sort"]) || "relevance",
    };
    // Same feed + order as /discover server render (see loadDiscoverFeed).
    const events = await loadDiscoverFeed(filters);
    const wingmen = await listPublicWingmen();
    return NextResponse.json(
      {
        events,
        bookableCount: events.filter((item) => item.canBook || item.bookable).length,
        verifiedWingmanCount: wingmen.length,
        discoveryOnly: false,
        note: "Published Neon catalog nights. Wingman Book Now uses each listing’s stored price; payment is not a venue-confirmed reservation.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return jsonError("Events are unavailable right now.", 503);
  }
}
