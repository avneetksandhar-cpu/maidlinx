import { describe, expect, it } from "vitest";
import { customerFareText } from "@/lib/catalog/customer-copy";
import { experienceLineCharge, presentListingPrice } from "@/lib/catalog/pricing";

describe("two-guest pricing", () => {
  it("charges standard dinner $450 total for one guest and for two guests", () => {
    const one = experienceLineCharge({ slug: "dinner", priceCents: 45_000, priceType: "per_booking" }, 1);
    const two = experienceLineCharge({ slug: "dinner", priceCents: 45_000, priceType: "per_booking" }, 2);
    expect(one.lineCents).toBe(45_000);
    expect(two.lineCents).toBe(45_000);
    expect(one.perPerson).toBe(false);
    expect(two.perPerson).toBe(false);
    expect(customerFareText({ cents: 45_000, slug: "dinner", priceType: "per_booking" })).toBe("$450 total · up to 2 guests");
  });

  it("charges standard nightlife $500 as the booking total for 1 guest", () => {
    const charge = experienceLineCharge({ slug: "nightclub", priceCents: 50_000, priceType: "per_person" }, 1);
    expect(charge.lineCents).toBe(50_000);
    expect(charge.perPerson).toBe(false);
    expect(experienceLineCharge({ slug: "nightclub", priceCents: 50_000, priceType: "per_person" }, 2).lineCents).toBe(50_000);
    expect(presentListingPrice({ slug: "nightclub", experiencePriceCents: 50_000, priceType: "per_person" }).mode).toBe("category");
    expect(customerFareText({ cents: 50_000, slug: "nightclub", priceType: "per_person" })).toBe("$500 total · 1 guest");
  });

  it("keeps yacht at the listing total for 1 guest", () => {
    const charge = experienceLineCharge({ slug: "yacht", priceCents: 40_000, priceType: "per_person" }, 1);
    expect(charge.lineCents).toBe(40_000);
    expect(charge.perPerson).toBe(false);
    expect(experienceLineCharge({ slug: "yacht", priceCents: 40_000, priceType: "per_person" }, 2).lineCents).toBe(40_000);
    expect(customerFareText({ cents: 40_000, slug: "yacht", priceType: "per_person" })).toBe("$400 total · 1 guest");
  });

  it("treats a custom nightlife amount as one total for that event", () => {
    const charge = experienceLineCharge({ slug: "nightclub", priceCents: 88_000, priceType: "per_person" }, 1);
    expect(charge.lineCents).toBe(88_000);
    expect(presentListingPrice({ slug: "nightclub", experiencePriceCents: 88_000, priceType: "per_booking" }).mode).toBe("custom");
    expect(customerFareText({ cents: 88_000, slug: "nightclub", priceType: "per_booking" })).toBe("$880 total · 1 guest");
  });

  it("refuses a third guest and a missing price", () => {
    expect(() => experienceLineCharge({ slug: "dinner", priceCents: 45_000, priceType: "per_booking" }, 3)).toThrow(/1 or 2/);
    expect(customerFareText({ cents: 0, slug: "nightclub", priceType: "per_booking" })).toBe("");
  });
});
