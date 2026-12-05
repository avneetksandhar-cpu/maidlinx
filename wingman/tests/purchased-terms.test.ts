import { describe, expect, it } from "vitest";
import { includedForCustomer, meetingInstructionsForCustomer, readPurchasedTerms } from "@/lib/bookings/purchased-terms";

const plan = {
  purchased: {
    included: "Hosted night saved at checkout.",
    instructions: "Meet at the door saved at checkout.",
    address: "1 Saved Street",
    amountCents: 12000,
    currency: "usd",
    guestCount: 1,
    experienceName: "Test Night",
    venueName: "Test Venue",
  },
  meetingInstructions: "Use the side entrance.",
};

describe("purchased booking terms", () => {
  it("keeps the checkout snapshot when the live listing copy changes", () => {
    expect(readPurchasedTerms(plan)?.amountCents).toBe(12000);
    expect(includedForCustomer(plan, "Listing was edited", true)).toBe("Hosted night saved at checkout.");
    expect(includedForCustomer({ purchased: plan.purchased }, "Listing was edited", true)).toBe("Hosted night saved at checkout.");
  });

  it("lets an admin meeting instruction replace the purchased one", () => {
    expect(meetingInstructionsForCustomer(plan)).toBe("Use the side entrance.");
    expect(meetingInstructionsForCustomer({ purchased: plan.purchased })).toBe("Meet at the door saved at checkout.");
  });

  it("does not copy a live listing onto a settled booking that has no snapshot", () => {
    expect(includedForCustomer({}, "Current listing copy", true)).toBeNull();
    expect(includedForCustomer({}, "Current listing copy", false)).toBe("Current listing copy");
  });
});
