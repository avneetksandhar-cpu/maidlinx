import type { CartItemInput } from "@/lib/catalog/types";

/** Pay one cart line or the whole cart. Missing ids charge nothing. */
export function cartItemsToCharge(
  items: CartItemInput[],
  itemId: string | null | undefined,
): CartItemInput[] {
  if (!itemId) return items;
  return items.filter((item) => item.id === itemId);
}
