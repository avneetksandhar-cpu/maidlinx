import { describe, expect, it } from "vitest";
import {
  isCustomerProfileComplete,
  missingRequiredProfileFields,
  parseSignupProfile,
  requiredCityError,
  requiredDobError,
  requiredNameError,
  requiredPhoneError,
  requiredPhotoDataUrlError,
} from "@/lib/profile/required";

const tinyJpeg =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z";

describe("required customer profile fields", () => {
  it("lists every missing required field", () => {
    expect(missingRequiredProfileFields({})).toEqual([
      "displayName",
      "phone",
      "city",
      "dateOfBirth",
      "photo",
    ]);
    expect(
      isCustomerProfileComplete({
        displayName: "Ava Night",
        phone: "+13055550199",
        city: "Miami",
        dateOfBirth: "1995-06-15",
        hasPhoto: true,
      }),
    ).toBe(true);
  });

  it("rejects incomplete signup payloads with clear errors", () => {
    expect(parseSignupProfile({}).ok).toBe(false);
    expect(requiredNameError(" ")).toMatch(/full name/i);
    expect(requiredPhoneError("123")).toMatch(/phone/i);
    expect(requiredCityError("")).toMatch(/city/i);
    expect(requiredDobError("2015-01-01")).toMatch(/21/i);
    expect(requiredPhotoDataUrlError("")).toMatch(/photo/i);

    const ok = parseSignupProfile({
      displayName: "Ava Night",
      phone: "(305) 555-0199",
      city: "Miami",
      dob: "1995-06-15",
      photoUrl: tinyJpeg,
      terms: true,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.profile.phone).toBe("+13055550199");
      expect(ok.profile.dateOfBirth).toBe("1995-06-15");
      expect(ok.profile.firstName).toBe("Ava");
      expect(ok.profile.lastName).toBe("Night");
    }
  });

  it("requires a phone number at account creation", () => {
    const base = {
      displayName: "Ava Night",
      city: "Miami",
      dob: "1995-06-15",
      photoUrl: tinyJpeg,
      terms: true,
    };
    for (const phone of [undefined, "", "   ", "123", "555-0199"]) {
      const result = parseSignupProfile({ ...base, phone });
      expect(result.ok, String(phone)).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/phone/i);
    }
    expect(parseSignupProfile({ ...base, phone: "(305) 555-0199" }).ok).toBe(true);
  });

  it("rejects each other missing mandatory signup field", () => {
    const full = {
      displayName: "Ava Night",
      phone: "(305) 555-0199",
      city: "Miami",
      dob: "1995-06-15",
      photoUrl: tinyJpeg,
      terms: true,
    };
    for (const key of ["displayName", "city", "dob", "photoUrl", "terms"] as const) {
      const body: Record<string, unknown> = { ...full };
      delete body[key];
      expect(parseSignupProfile(body).ok, key).toBe(false);
    }
  });
});
