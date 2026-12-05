import { acquisitionSource, sanitizeCampaign, type AcquisitionSource } from "@/lib/analytics/attribution";
import { isProductEvent, publicId, type ProductEventName } from "@/lib/analytics/events";

const BLOCKED = /password|secret|token|card|cvc|cvv|pan|ssn|dob|birth|phone|email|document|passport|license|government|base64|selfie/i;

export type CleanEvent = {
  name: ProductEventName;
  visitorId: string | null;
  userId: string | null;
  market: "miami" | null;
  experienceId: string | null;
  wingmanId: string | null;
  bookingId: string | null;
  source: AcquisitionSource | null;
  campaign: string | null;
  amountCents: number | null;
  dedupeKey: string | null;
};

export function sanitizeClientBody(input: unknown): CleanEvent | null {
  if (!input || typeof input !== "object") return null;
  const body = input as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (BLOCKED.test(key)) return null;
  }
  const name = String(body.event ?? body.name ?? "");
  if (!isProductEvent(name)) return null;
  const amount = body.amountCents;
  const amountCents = typeof amount === "number" && Number.isInteger(amount) && amount >= 0 && amount <= 10_000_000 ? amount : null;
  const market = body.market === "miami" ? "miami" : null;
  return {
    name,
    visitorId: publicId(body.visitorId),
    userId: publicId(body.userId),
    market,
    experienceId: publicId(body.experienceId),
    wingmanId: publicId(body.wingmanId),
    bookingId: publicId(body.bookingId),
    source: acquisitionSource(typeof body.source === "string" ? body.source : null),
    campaign: sanitizeCampaign(typeof body.campaign === "string" ? body.campaign : null),
    amountCents,
    dedupeKey: dedupeKey(body.dedupeKey),
  };
}

function dedupeKey(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!/^[a-z0-9:_-]{3,80}$/i.test(text)) return null;
  return text;
}
