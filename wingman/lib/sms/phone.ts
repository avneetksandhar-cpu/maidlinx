/** A booking text number must include a country code. Stored as E.164. */
export function bookingPhoneE164(countryCode: string, national: string): string | null {
  const cc = countryCode.replace(/\D/g, "");
  let digits = national.replace(/\D/g, "");
  if (!cc || cc.length > 3 || !digits) return null;
  if (cc === "1") {
    if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
    if (digits.length !== 10) return null;
    return `+1${digits}`;
  }
  if (digits.startsWith(cc)) digits = digits.slice(cc.length);
  if (digits.length < 6 || digits.length > 12) return null;
  const combined = `${cc}${digits}`;
  if (combined.length < 8 || combined.length > 15) return null;
  return `+${combined}`;
}

export function isE164(value: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(value);
}
