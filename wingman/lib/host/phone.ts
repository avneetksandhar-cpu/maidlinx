/** Display a US number as (305) 298-9882. Keep a leading + for other countries. */
export function formatPhoneInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("+") && !trimmed.startsWith("+1")) {
    const digits = trimmed.replace(/\D/g, "").slice(0, 15);
    return digits ? `+${digits}` : "+";
  }
  let digits = trimmed.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  if (!digits) return "";
  if (digits.length < 4) return `(${digits}`;
  if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

export function phoneError(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.startsWith("+") && !trimmed.startsWith("+1")) {
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) return "Enter a valid phone number.";
    return null;
  }
  const digits = trimmed.replace(/\D/g, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (local.length !== 10) return "Enter a valid phone number.";
  return null;
}

/** Store US numbers as +1 and 10 digits. Leave other international numbers as +digits. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("+") && !trimmed.startsWith("+1")) {
    return `+${trimmed.replace(/\D/g, "").slice(0, 15)}`;
  }
  let digits = trimmed.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length === 10) return `+1${digits}`;
  return trimmed;
}
