"use client";

import { normalizePartyItem, partyAdjustmentNote } from "@/lib/catalog/party-size";
import type { CartItemInput } from "@/lib/catalog/types";
import { loadCart, saveCart } from "@/lib/cart/store";

export const PARTY_NOTICE_KEY = "wm_party_size_notice";

export function readPartyNotice(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const text = sessionStorage.getItem(PARTY_NOTICE_KEY);
    return text && text.trim() ? text.trim() : null;
  } catch {
    return null;
  }
}

/** Snap unpaid local cart lines to the category party size before checkout. */
export function reconcileCartPartySizes(): CartItemInput[] {
  const loaded = loadCart();
  const notes: string[] = [];
  let changed = false;
  const next = loaded.map((item) => {
    const result = normalizePartyItem(item);
    if (!result.adjusted) return item;
    changed = true;
    if (result.item.guestCount !== item.guestCount) {
      notes.push(partyAdjustmentNote(item, result.item.guestCount));
    }
    return result.item;
  });
  if (!changed) return loaded;
  if (notes.length) {
    try {
      sessionStorage.setItem(PARTY_NOTICE_KEY, notes.join(" "));
    } catch {
      /* Private mode can block session storage. The updated count still shows. */
    }
  }
  return saveCart(next);
}
