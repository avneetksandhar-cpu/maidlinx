import type { CartItemInput } from "@/lib/catalog/types";

/** The booking step that put this line in the cart. Null when the line has no event. */
export function bookingStepBackHref(item: CartItemInput | null | undefined): string | null {
  const eventId = item?.eventId?.trim();
  if (!eventId) return null;
  if (item?.kind === "vip_table") return `/experience/${eventId}`;

  const params = new URLSearchParams();
  if (item?.catalogSlug) params.set("slug", item.catalogSlug);
  if (item?.startsAt) params.set("startsAt", item.startsAt);
  if (item?.guestCount && item.guestCount > 0) params.set("guests", String(item.guestCount));
  if (item?.groupComposition === "man" || item?.groupComposition === "woman") {
    params.set("group", item.groupComposition);
  }
  const nightclub = item?.catalogSlug === "nightclub" || Boolean(item?.drinkOption);
  if (nightclub) {
    if (item?.drinkOption) params.set("drink", item.drinkOption);
    return `/experience/${eventId}/package/drink?${params.toString()}`;
  }
  return `/experience/${eventId}/package/guests?${params.toString()}`;
}

/** Checkout pays one line when `item` is set; otherwise the latest line is the one just added. */
export function cartBackItem(items: CartItemInput[], itemId?: string | null): CartItemInput | null {
  if (itemId) {
    const match = items.find((item) => item.id === itemId);
    if (match) return match;
  }
  return items.length > 0 ? items[items.length - 1] : null;
}
