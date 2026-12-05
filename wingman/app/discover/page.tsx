import { DiscoverScreen } from "./DiscoverScreen";
import { loadMappedPublicEvents } from "@/lib/marketplace/public-feed";
import { listPublicPlaces } from "@/lib/places/public";

export const dynamic = "force-dynamic";

export default async function DiscoverPage() {
  const [placeRows, eventRows] = await Promise.all([
    listPublicPlaces().catch(() => []),
    loadMappedPublicEvents().catch(() => []),
  ]);
  const initialPlaces = placeRows.map((place) => ({
    id: place.id,
    name: place.name,
    slug: place.slug,
    category: place.category,
    neighborhood: place.contentStatus === "VERIFIED" ? place.neighborhood ?? "" : "",
    image: place.heroImage,
  }));
  return <DiscoverScreen initialPlaces={initialPlaces} initialEvents={eventRows} />;
}
