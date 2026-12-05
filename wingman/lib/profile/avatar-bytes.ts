/** Cropped avatar bytes. The browser converts HEIC before upload; the server checks the bytes. */

export const AVATAR_MAX_BYTES = 4_500_000;
export const AVATAR_SOURCE_MAX_BYTES = 8 * 1024 * 1024;

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heim", "heis"]);

export type StoredImageKind = "jpeg" | "png" | "webp";

export function sniffImage(bytes: Uint8Array): StoredImageKind | "heic" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return jpegHasEnd(bytes) ? "jpeg" : null;
  }
  if (
    bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12
    && bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) {
    return "webp";
  }
  if (isHeic(bytes)) return "heic";
  return null;
}

function jpegHasEnd(bytes: Uint8Array): boolean {
  const start = Math.max(2, bytes.length - 64);
  for (let i = bytes.length - 2; i >= start; i -= 1) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return true;
  }
  return false;
}

function isHeic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) return false;
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
  return HEIC_BRANDS.has(brand);
}

export function assessAvatarBytes(
  bytes: Uint8Array,
): { ok: true; kind: StoredImageKind } | { ok: false; status: number; error: string } {
  if (bytes.length === 0) return { ok: false, status: 400, error: "Choose a photo first." };
  if (bytes.length > AVATAR_MAX_BYTES) {
    return { ok: false, status: 413, error: "That photo is too large. Crop it and try again." };
  }
  const kind = sniffImage(bytes);
  if (kind === "heic") {
    return {
      ok: false,
      status: 415,
      error: "This HEIC photo could not be converted. Choose a JPEG or PNG, or take a new photo.",
    };
  }
  if (!kind) return { ok: false, status: 400, error: "Use a JPEG, PNG, or WebP photo." };
  return { ok: true, kind };
}

export function assessProfileWrite(input: {
  userId: string | null | undefined;
  requestedUserId?: string | null;
}): { ok: true; userId: string } | { ok: false; status: number; error: string } {
  if (!input.userId) return { ok: false, status: 401, error: "Sign in required." };
  if (input.requestedUserId && input.requestedUserId !== input.userId) {
    return { ok: false, status: 403, error: "You can only update your own profile." };
  }
  return { ok: true, userId: input.userId };
}

export function imageMime(kind: StoredImageKind): string {
  if (kind === "png") return "image/png";
  if (kind === "webp") return "image/webp";
  return "image/jpeg";
}

const DATA_URL = /^data:(image\/(?:jpeg|png|webp))(?:;seq=([0-9]{10,16}))?;base64,([a-z0-9+/=\s]+)$/i;

export function toDataUrl(kind: StoredImageKind, bytes: Uint8Array): string {
  const payload = Buffer.from(bytes).toString("base64");
  return `data:${imageMime(kind)};base64,${payload}`;
}

/** Generation embedded beside the mime so an older upload can be rejected without a new column. */
export function dataUrlSeq(value: string | null | undefined): string | null {
  const match = DATA_URL.exec(String(value ?? "").trim());
  return match?.[2] && /^[0-9]{10,16}$/.test(match[2]) ? match[2] : null;
}

export function withDataUrlSeq(dataUrl: string, seq: string): string {
  if (!/^[0-9]{10,16}$/.test(seq)) return dataUrl;
  if (dataUrlSeq(dataUrl)) return dataUrl.replace(/;seq=[0-9]{10,16};base64,/i, `;seq=${seq};base64,`);
  if (!/^data:image\/(?:jpeg|png|webp);base64,/i.test(dataUrl)) return dataUrl;
  return dataUrl.replace(/;base64,/i, `;seq=${seq};base64,`);
}

export function dataUrlToBytes(value: string): { mime: string; bytes: Uint8Array } | null {
  const match = DATA_URL.exec(value.trim());
  const mime = match?.[1];
  const payload = match?.[3];
  if (!mime || !payload) return null;
  const bytes = new Uint8Array(Buffer.from(payload.replace(/\s/g, ""), "base64"));
  const sniffed = assessAvatarBytes(bytes);
  if (!sniffed.ok) return null;
  return { mime: imageMime(sniffed.kind), bytes };
}
