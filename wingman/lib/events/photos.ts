/**
 * Official event photo helpers. Prefer Ticketmaster / licensed venue URLs.
 * Never AI-generate, never invent stock, never use liv.jpg / e11even.jpg.
 */

import { isBannedStockPhotoUrl } from "@/lib/events/sync-policy";
import { isAuthorizedTicketmasterImageUrl } from "@/lib/events/ticketmaster-filter";

export type PhotoAuditStatus =
  | "verified_official"
  | "missing_official_photo"
  | "banned_stock"
  | "unverified";

export type EventPhotoRow = {
  id: string;
  name: string;
  image_url?: string | null;
  image_usage_verified?: boolean | null;
  image_attribution?: string | null;
};

export function auditEventPhoto(row: EventPhotoRow): {
  status: PhotoAuditStatus;
  flag: string | null;
  imageUrl: string | null;
} {
  const url = row.image_url ? String(row.image_url).trim() : "";
  if (!url) {
    return {
      status: "missing_official_photo",
      flag: "Missing official photo",
      imageUrl: null,
    };
  }
  if (isBannedStockPhotoUrl(url)) {
    return {
      status: "banned_stock",
      flag: "Missing official photo",
      imageUrl: null,
    };
  }
  if (!row.image_usage_verified) {
    return {
      status: "unverified",
      flag: "Missing official photo",
      imageUrl: null,
    };
  }
  return {
    status: "verified_official",
    flag: null,
    imageUrl: url,
  };
}

export function isAcceptableOfficialPhotoUrl(url: string | null | undefined): boolean {
  if (!url || isBannedStockPhotoUrl(url)) return false;
  if (isAuthorizedTicketmasterImageUrl(url)) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    // Local licensed venue files under /photos/venues are acceptable when already stored.
    if (url.startsWith("/photos/")) return true;
    return true;
  } catch {
    return url.startsWith("/photos/");
  }
}

/** Best-effort HEAD/GET content-type check. Failures do not block sync. */
export async function validateImageUrl(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; contentType: string | null }> {
  if (!isAcceptableOfficialPhotoUrl(url)) {
    return { ok: false, contentType: null };
  }
  if (url.startsWith("/")) {
    return { ok: true, contentType: "image/*" };
  }
  try {
    const head = await fetchImpl(url, { method: "HEAD" });
    const contentType = head.headers.get("content-type");
    if (head.ok && contentType && contentType.toLowerCase().startsWith("image/")) {
      return { ok: true, contentType };
    }
    // Some CDNs reject HEAD — try a tiny ranged GET.
    const get = await fetchImpl(url, {
      method: "GET",
      headers: { Range: "bytes=0-64" },
    });
    const getType = get.headers.get("content-type");
    if ((get.ok || get.status === 206) && getType && getType.toLowerCase().startsWith("image/")) {
      return { ok: true, contentType: getType };
    }
    return { ok: false, contentType: getType };
  } catch {
    return { ok: false, contentType: null };
  }
}

export function summarizePhotoAudit(rows: EventPhotoRow[]) {
  let verified = 0;
  let missing = 0;
  const flagged: Array<{ id: string; name: string; flag: string }> = [];
  for (const row of rows) {
    const result = auditEventPhoto(row);
    if (result.status === "verified_official") verified += 1;
    else {
      missing += 1;
      if (result.flag) flagged.push({ id: row.id, name: row.name, flag: result.flag });
    }
  }
  return {
    total: rows.length,
    withVerifiedWorkingPhotos: verified,
    missingOfficialPhotos: missing,
    flagged,
  };
}
