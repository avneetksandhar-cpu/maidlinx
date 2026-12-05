import { normalizePhone } from "@/lib/host/phone";
import {
  requiredCityError,
  requiredDobError,
  requiredNameError,
  requiredPhoneError,
} from "@/lib/profile/required";

const CURRENCIES = new Set(["USD"]);

export type ProfileWrite = {
  display_name?: string;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string;
  city?: string;
  date_of_birth?: string;
  currency_code?: string;
};

const COLUMN_FOR: Record<keyof ProfileWrite, string> = {
  display_name: "display_name",
  first_name: "first_name",
  last_name: "last_name",
  phone: "phone",
  city: "city",
  date_of_birth: "date_of_birth",
  currency_code: "currency_code",
};

export function planProfileUpdate(
  body: Record<string, unknown>,
  columns: Set<string>,
): { ok: true; write: ProfileWrite } | { ok: false; error: string } {
  if (typeof body.email === "string" && body.email.trim()) {
    return {
      ok: false,
      error: "Confirm a new sign-in email from Email settings. This screen does not change it.",
    };
  }
  if ("photoUrl" in body || "photo_url" in body) {
    return { ok: false, error: "Save the photo with the photo button. Text changes stay separate." };
  }

  const write: ProfileWrite = {};

  if ("displayName" in body) {
    const nameError = requiredNameError(body.displayName);
    if (nameError) return { ok: false, error: nameError };
    const name = String(body.displayName).replace(/\s+/g, " ").trim();
    write.display_name = name;
  }
  if ("firstName" in body) {
    const name = cleanLine(body.firstName, 60);
    if (!name.ok) return name;
    if (!name.value) return { ok: false, error: "Enter your first name." };
    write.first_name = name.value;
  }
  if ("lastName" in body) {
    const name = cleanLine(body.lastName, 60);
    if (!name.ok) return name;
    if (!name.value) return { ok: false, error: "Enter your last name." };
    write.last_name = name.value;
  }
  if ("phone" in body) {
    const phoneErr = requiredPhoneError(body.phone);
    if (phoneErr) return { ok: false, error: phoneErr };
    write.phone = normalizePhone(String(body.phone));
  }
  if ("city" in body) {
    const cityErr = requiredCityError(body.city);
    if (cityErr) return { ok: false, error: cityErr };
    write.city = String(body.city).replace(/\s+/g, " ").trim();
  }
  if ("dateOfBirth" in body || "dob" in body) {
    const raw = "dateOfBirth" in body ? body.dateOfBirth : body.dob;
    const dobErr = requiredDobError(raw);
    if (dobErr) return { ok: false, error: dobErr };
    write.date_of_birth = String(raw).trim().slice(0, 10);
  }
  if ("currency" in body) {
    const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "";
    if (!CURRENCIES.has(currency)) return { ok: false, error: "Currency is USD only." };
    write.currency_code = "USD";
  }

  const keys = Object.keys(write) as Array<keyof ProfileWrite>;
  if (keys.length === 0) return { ok: false, error: "Nothing to save." };
  for (const key of keys) {
    if (!columns.has(COLUMN_FOR[key])) {
      return { ok: false, error: "That profile detail cannot be saved yet." };
    }
  }
  return { ok: true, write };
}

function cleanLine(
  value: unknown,
  max: number,
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string") return { ok: false, error: "Check the highlighted fields and try again." };
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length > max) return { ok: false, error: "That entry is too long." };
  if (/[\u0000-\u001f]/.test(text)) return { ok: false, error: "That entry has unsupported characters." };
  return { ok: true, value: text };
}

export function splitDisplayName(displayName: string | null, firstName: string | null, lastName: string | null) {
  if ((firstName && firstName.trim()) || (lastName && lastName.trim())) {
    return { firstName: firstName?.trim() ?? "", lastName: lastName?.trim() ?? "" };
  }
  const parts = (displayName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0] ?? "", lastName: "" };
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}
