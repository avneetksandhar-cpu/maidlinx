import { describe, expect, it } from "vitest";
import {
  displayedGuestCount,
  fixedPartySize,
  normalizePartyItem,
  occupiedSeats,
  occupiedSeatsSql,
  partySizeMismatch,
  unpaidPartyNote,
} from "@/lib/catalog/party-size";
import { experienceLineCharge } from "@/lib/catalog/pricing";
import { customerFareText } from "@/lib/catalog/customer-copy";

describe("fixed party size", () => {
  it("locks nightclub and yacht, and leaves dinner and pool party as a 1-or-2 choice", () => {
    expect(fixedPartySize("nightclub")).toBe(1);
    expect(fixedPartySize("nightlife")).toBe(1);
    expect(fixedPartySize("yacht")).toBe(1);
    expect(fixedPartySize("dinner")).toBeNull();
    expect(fixedPartySize("pool_party")).toBeNull();
    expect(partySizeMismatch("nightclub", 2)).toMatch(/1 person/);
    expect(partySizeMismatch("dinner", 1)).toBeNull();
    expect(partySizeMismatch("dinner", 2)).toBeNull();
    expect(partySizeMismatch("pool_party", 1)).toBeNull();
  });

  it("occupies 1 nightclub or yacht seat and the stored dinner guest count", () => {
    expect(occupiedSeats("nightclub", 2)).toBe(1);
    expect(occupiedSeats("yacht", 2)).toBe(1);
    expect(occupiedSeats("dinner", 1)).toBe(1);
    expect(occupiedSeats("dinner", 2)).toBe(2);
    expect(occupiedSeats("pool_party", 2)).toBe(2);
    const sql = occupiedSeatsSql("e.experience_category", "r.group_size");
    expect(sql).toContain("nightclub");
    expect(sql).toContain("THEN 1");
    expect(sql).not.toContain("dinner");
  });

  it("rewrites an unpaid cart line and clears a plus-one when the booking is for one person", () => {
    const nightclub = normalizePartyItem({
      catalogSlug: "nightclub",
      guestCount: 2,
      groupComposition: "woman",
      experienceName: "Nightclub",
    });
    expect(nightclub.adjusted).toBe(true);
    expect(nightclub.item.guestCount).toBe(1);
    expect(nightclub.item.groupComposition).toBeNull();

    const dinner = normalizePartyItem({ catalogSlug: "dinner", guestCount: 1, experienceName: "Dinner" });
    expect(dinner.adjusted).toBe(false);
    expect(dinner.item.guestCount).toBe(1);

    const pool = normalizePartyItem({ catalogSlug: "pool_party", guestCount: 2, experienceName: "Pool" });
    expect(pool.adjusted).toBe(false);
    expect(pool.item.guestCount).toBe(2);
  });

  it("keeps dinner, nightclub, and yacht prices as the booking total", () => {
    expect(experienceLineCharge({ slug: "dinner", priceCents: 45_000, priceType: "per_booking" }, 2).lineCents).toBe(45_000);
    expect(experienceLineCharge({ slug: "nightclub", priceCents: 50_000, priceType: "per_person" }, 1).lineCents).toBe(50_000);
    expect(experienceLineCharge({ slug: "yacht", priceCents: 40_000, priceType: "per_person" }, 1).lineCents).toBe(40_000);
    expect(experienceLineCharge({ slug: "yacht", priceCents: 40_000, priceType: "per_person" }, 1).perPerson).toBe(false);
    expect(customerFareText({ cents: 45_000, slug: "dinner", priceType: "per_booking" })).toBe("$450 total · up to 2 guests");
    expect(customerFareText({ cents: 50_000, slug: "nightclub", priceType: "per_person" })).toBe("$500 total · 1 guest");
    expect(customerFareText({ cents: 40_000, slug: "yacht", priceType: "per_person" })).toBe("$400 total · 1 guest");
  });

  it("keeps a dinner guest count of 1 or 2, and keeps a paid booking's stored guest count", () => {
    expect(
      displayedGuestCount({ catalogSlug: "dinner", stored: 1, status: "payment_pending", paymentStatus: null }),
    ).toBe(1);
    expect(
      displayedGuestCount({ catalogSlug: "dinner", stored: 2, status: "payment_pending", paymentStatus: null }),
    ).toBe(2);
    expect(unpaidPartyNote({ catalogSlug: "dinner", stored: 1, status: "accepted", paymentStatus: null })).toBeNull();
    expect(displayedGuestCount({ catalogSlug: "yacht", stored: 2, status: "paid", paymentStatus: "paid" })).toBe(2);
    expect(displayedGuestCount({ catalogSlug: "nightclub", stored: 2, status: "completed", paymentStatus: "paid" })).toBe(2);
    expect(unpaidPartyNote({ catalogSlug: "yacht", stored: 2, status: "paid", paymentStatus: "paid" })).toBeNull();
  });
});
