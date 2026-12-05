import { describe, expect, it } from "vitest";
import { planProfileUpdate, splitDisplayName } from "@/lib/profile/fields";

const columns = new Set([
  "display_name",
  "first_name",
  "last_name",
  "phone",
  "city",
  "date_of_birth",
  "currency_code",
  "photo_url",
]);

describe("profile field updates", () => {
  it("requires a valid phone and never clears it", () => {
    const planned = planProfileUpdate({ phone: "(305) 555-0199" }, columns);
    expect(planned).toEqual({ ok: true, write: { phone: "+13055550199" } });
    expect(planProfileUpdate({ phone: "" }, columns)).toMatchObject({ ok: false });
    expect(planProfileUpdate({ phone: "123" }, columns)).toMatchObject({ ok: false });
  });

  it("rejects empty name or city and refuses email changes here", () => {
    expect(planProfileUpdate({ displayName: "  " }, columns)).toMatchObject({ ok: false });
    expect(planProfileUpdate({ city: "" }, columns)).toMatchObject({ ok: false });
    const email = planProfileUpdate({ email: "new@example.com", displayName: "Ava" }, columns);
    expect(email.ok).toBe(false);
    if (!email.ok) expect(email.error).toMatch(/sign-in email/i);
  });

  it("requires a 21+ date of birth when that field is sent", () => {
    expect(planProfileUpdate({ dateOfBirth: "2015-01-01" }, columns)).toMatchObject({ ok: false });
    expect(planProfileUpdate({ dateOfBirth: "1994-04-12" }, columns)).toEqual({
      ok: true,
      write: { date_of_birth: "1994-04-12" },
    });
  });

  it("rejects a photo stuffed into the text save", () => {
    expect(planProfileUpdate({ photoUrl: "data:image/jpeg;base64,aa" }, columns)).toMatchObject({ ok: false });
  });

  it("keeps an unsaved name split only as a prefill", () => {
    expect(splitDisplayName("Ava Night", null, null)).toEqual({ firstName: "Ava", lastName: "Night" });
    expect(splitDisplayName("Ava Night", "Stored", "")).toEqual({ firstName: "Stored", lastName: "" });
  });
});
