import { createHmac, timingSafeEqual } from "node:crypto";

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("Pass signing is not configured.");
  return value;
}

export function signPassCode(code: string) {
  return createHmac("sha256", secret()).update(`pass:${code}`).digest("base64url");
}

export function passCheckinUrl(code: string) {
  const app = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005";
  const token = signPassCode(code);
  return `${app}/checkin/${encodeURIComponent(code)}?token=${encodeURIComponent(token)}`;
}

export function passTokenMatches(code: string, token: string) {
  try {
    const expected = signPassCode(code);
    const a = Buffer.from(expected);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
