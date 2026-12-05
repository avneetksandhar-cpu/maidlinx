export const ACQUISITION_SOURCES = ["instagram", "tiktok", "direct", "referral", "qr", "campaign"] as const;

export type AcquisitionSource = (typeof ACQUISITION_SOURCES)[number];

const SOURCE_SET = new Set<string>(ACQUISITION_SOURCES);

export function acquisitionSource(value: string | null | undefined): AcquisitionSource | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  return SOURCE_SET.has(normalized) ? (normalized as AcquisitionSource) : null;
}

export function sourceFromParams(params: URLSearchParams): AcquisitionSource | null {
  const raw = (params.get("utm_source") || params.get("src") || "").trim().toLowerCase();
  const medium = (params.get("utm_medium") || "").trim().toLowerCase();
  const hasReferral = Boolean(params.get("ref") || params.get("referral"));
  if (raw === "instagram" || raw === "ig" || raw === "insta") return "instagram";
  if (raw === "tiktok" || raw === "tt") return "tiktok";
  if (raw === "qr" || medium === "qr") return "qr";
  if (raw === "referral" || medium === "referral" || hasReferral) return "referral";
  if (raw === "campaign" || medium === "campaign" || params.get("utm_campaign")) return "campaign";
  if (raw === "direct") return "direct";
  return null;
}

export function campaignFromParams(params: URLSearchParams): string | null {
  return sanitizeCampaign(params.get("utm_campaign"));
}

export function sanitizeCampaign(value: string | null | undefined): string | null {
  const cleaned = String(value ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return cleaned || null;
}
