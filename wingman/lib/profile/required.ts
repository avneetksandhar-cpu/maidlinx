import { assertAdult } from "@/lib/marketplace/wingman-application";
import { normalizePhone, phoneError } from "@/lib/host/phone";
import { acceptedPhotoDataUrl, PROFILE_PHOTO_DATA_URL_MAX } from "@/lib/profile/photo-limit";

export const REQUIRED_PROFILE_FIELDS = [
  "displayName",
  "phone",
  "city",
  "dateOfBirth",
  "photo",
] as const;

export type RequiredProfileField = (typeof REQUIRED_PROFILE_FIELDS)[number];

export const REQUIRED_FIELD_LABELS: Record<RequiredProfileField, string> = {
  displayName: "full name",
  phone: "phone number",
  city: "city",
  dateOfBirth: "date of birth",
  photo: "profile photo",
};

export type ProfileCompletenessInput = {
  displayName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  city?: string | null;
  dateOfBirth?: string | null;
  photoUrl?: string | null;
  hasPhoto?: boolean;
};

export function profileDisplayName(profile: ProfileCompletenessInput): string {
  const display = (profile.displayName ?? "").replace(/\s+/g, " ").trim();
  if (display) return display;
  return [profile.firstName, profile.lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

export function missingRequiredProfileFields(profile: ProfileCompletenessInput): RequiredProfileField[] {
  const missing: RequiredProfileField[] = [];
  if (profileDisplayName(profile).length < 2) missing.push("displayName");
  if (!profile.phone || phoneError(profile.phone)) missing.push("phone");
  if (!(profile.city ?? "").trim() || (profile.city ?? "").trim().length < 2) missing.push("city");
  if (assertAdult((profile.dateOfBirth ?? "").trim().slice(0, 10))) missing.push("dateOfBirth");
  const hasPhoto = profile.hasPhoto === true || Boolean((profile.photoUrl ?? "").trim());
  if (!hasPhoto) missing.push("photo");
  return missing;
}

export function isCustomerProfileComplete(profile: ProfileCompletenessInput): boolean {
  return missingRequiredProfileFields(profile).length === 0;
}

export function requiredNameError(value: unknown): string | null {
  if (typeof value !== "string") return "Enter your full name.";
  const name = value.replace(/\s+/g, " ").trim();
  if (name.length < 2) return "Enter your full name.";
  if (name.length > 80) return "That name is too long.";
  return null;
}

export function requiredPhoneError(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Enter your phone number.";
  return phoneError(value);
}

export function requiredCityError(value: unknown): string | null {
  if (typeof value !== "string") return "Enter your city.";
  const city = value.replace(/\s+/g, " ").trim();
  if (city.length < 2) return "Enter your city.";
  if (city.length > 80) return "That city name is too long.";
  return null;
}

export function requiredDobError(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Enter your date of birth.";
  const dob = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return "Enter your date of birth.";
  return assertAdult(dob);
}

export function requiredPhotoDataUrlError(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Upload a profile photo.";
  if (!acceptedPhotoDataUrl(value)) return "Use a JPEG, PNG, or WebP photo.";
  if (value.length > PROFILE_PHOTO_DATA_URL_MAX) return "That photo is too large. Choose a smaller one.";
  return null;
}

export function requiredTermsError(terms: unknown): string | null {
  if (terms !== true) return "Agree to the Terms and Privacy Policy.";
  return null;
}

export type SignupProfileFields = {
  displayName: string;
  firstName: string;
  lastName: string;
  phone: string;
  city: string;
  dateOfBirth: string;
  photoUrl: string;
};

export function parseSignupProfile(body: Record<string, unknown>):
  | { ok: true; profile: SignupProfileFields }
  | { ok: false; error: string } {
  const nameError = requiredNameError(body.displayName);
  if (nameError) return { ok: false, error: nameError };
  const phoneErr = requiredPhoneError(body.phone);
  if (phoneErr) return { ok: false, error: phoneErr };
  const cityErr = requiredCityError(body.city);
  if (cityErr) return { ok: false, error: cityErr };
  const dobErr = requiredDobError(body.dob ?? body.dateOfBirth);
  if (dobErr) return { ok: false, error: dobErr };
  const photoErr = requiredPhotoDataUrlError(body.photoUrl);
  if (photoErr) return { ok: false, error: photoErr };
  const termsErr = requiredTermsError(body.terms);
  if (termsErr) return { ok: false, error: termsErr };

  const displayName = String(body.displayName).replace(/\s+/g, " ").trim();
  const nameParts = displayName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] ?? "";
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";
  const dob = String(body.dob ?? body.dateOfBirth).trim().slice(0, 10);
  return {
    ok: true,
    profile: {
      displayName,
      firstName,
      lastName,
      phone: normalizePhone(String(body.phone)),
      city: String(body.city).replace(/\s+/g, " ").trim(),
      dateOfBirth: dob,
      photoUrl: String(body.photoUrl).trim(),
    },
  };
}
