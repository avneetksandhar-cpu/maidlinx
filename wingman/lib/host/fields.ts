const BAD_NAME = /^(undefined|null|nan|beta tester|test user|fresh demo|demo user|login user|new member|qa tester|browser applicant)$/i;

export function legitimateName(value: unknown): string {
  if (typeof value !== "string") return "";
  let text = value
    .replace(/^(undefined|null|nan)/i, "")
    .replace(/\b(undefined|null|NaN)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || BAD_NAME.test(text)) return "";
  return text;
}

export function legitimateEmail(value: unknown): string {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "";
  if (email.endsWith("@wingman.test")) return "";
  if (email.includes("undefined") || email.includes("null")) return "";
  return email;
}

/** A date of birth is shown only when it is a real stored date for someone 21 or older. */
export function legitimateDob(value: unknown, today = new Date()): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const [year, month, day] = value.split("-").map(Number);
  const born = new Date(year, month - 1, day);
  if (born.getFullYear() !== year || born.getMonth() !== month - 1 || born.getDate() !== day) return "";
  let age = today.getFullYear() - year;
  const beforeBirthday = today.getMonth() < born.getMonth() || (today.getMonth() === born.getMonth() && today.getDate() < born.getDate());
  if (beforeBirthday) age -= 1;
  if (age < 21 || age > 100) return "";
  return value;
}
