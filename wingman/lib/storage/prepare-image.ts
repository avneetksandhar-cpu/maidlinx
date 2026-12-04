/** Stored file cap. Matches VENUE_PHOTO_MAX_BYTES in venue-photo.ts. */
const STORED_PHOTO_MAX_BYTES = 1_500_000;

export const PHOTO_SOURCE_MAX_BYTES = 20 * 1024 * 1024;

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heim", "heis"]);

export type PreparedImage = {
  bytes: Uint8Array;
  extension: "jpg" | "png" | "webp";
};

export function sniffStoredImage(bytes: Uint8Array): "jpeg" | "png" | "webp" | "heic" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (
    bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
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
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!).toLowerCase();
    if (HEIC_BRANDS.has(brand)) return "heic";
  }
  return null;
}

function tooLarge(bytes: number): string {
  const mb = bytes / 1_000_000;
  const shown = mb >= 10 ? mb.toFixed(0) : mb.toFixed(1);
  return `This photo is ${shown} MB. The limit is 20 MB.`;
}

async function convertHeic(bytes: Uint8Array): Promise<Uint8Array> {
  const mod = (await import("heic-convert")) as {
    default?: (args: { buffer: Buffer; format: "JPEG"; quality: number }) => Promise<ArrayBuffer>;
  };
  const convert = mod.default;
  if (!convert) throw new Error("convert");
  let quality = 0.82;
  let output = new Uint8Array(await convert({ buffer: Buffer.from(bytes), format: "JPEG", quality }));
  while (output.length > STORED_PHOTO_MAX_BYTES && quality > 0.45) {
    quality -= 0.12;
    output = new Uint8Array(await convert({ buffer: Buffer.from(bytes), format: "JPEG", quality }));
  }
  return output;
}

/**
 * JPEG, PNG, and WebP pass through with their bytes (EXIF orientation stays on the file).
 * iPhone HEIC/HEIF is decoded to JPEG. libheif applies the HEIC rotation while converting.
 */
export async function prepareStoredImage(
  bytes: Uint8Array,
): Promise<{ ok: true } & PreparedImage | { ok: false; error: string }> {
  if (bytes.length === 0) return { ok: false, error: "Choose a photo first." };
  if (bytes.length > PHOTO_SOURCE_MAX_BYTES) return { ok: false, error: tooLarge(bytes.length) };
  const kind = sniffStoredImage(bytes);
  if (!kind) return { ok: false, error: "Use a JPEG, PNG, WebP, or iPhone HEIC photo." };

  let next = bytes;
  let extension: PreparedImage["extension"] = kind === "png" ? "png" : kind === "webp" ? "webp" : "jpg";
  if (kind === "heic") {
    try {
      next = await convertHeic(bytes);
      extension = "jpg";
    } catch {
      return {
        ok: false,
        error: "This HEIC photo could not be converted. Choose a JPEG or PNG, or take a new photo.",
      };
    }
    if (sniffStoredImage(next) !== "jpeg") {
      return { ok: false, error: "This HEIC photo could not be converted. Choose a JPEG or PNG, or take a new photo." };
    }
  }

  if (next.length > STORED_PHOTO_MAX_BYTES) {
    const shrunk = await shrinkToStoredCap(next);
    if (shrunk && sniffStoredImage(shrunk) === "jpeg" && shrunk.length <= STORED_PHOTO_MAX_BYTES) {
      next = shrunk;
      extension = "jpg";
    }
  }

  if (next.length > STORED_PHOTO_MAX_BYTES) {
    return { ok: false, error: "This photo is too large. Use a smaller JPEG, PNG, WebP, or HEIC under 1.5 MB." };
  }
  return { ok: true, bytes: next, extension };
}

/** Rotate and shrink a phone photo so the stored file stays under the cap. */
async function shrinkToStoredCap(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const sharpMod = await import("sharp");
    const sharp = sharpMod.default;
    let quality = 82;
    let edge = 2000;
    let output = await sharp(Buffer.from(bytes))
      .rotate()
      .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    while (output.length > STORED_PHOTO_MAX_BYTES && quality > 45) {
      quality -= 12;
      edge = Math.max(960, Math.round(edge * 0.8));
      output = await sharp(Buffer.from(bytes))
        .rotate()
        .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
    }
    return new Uint8Array(output);
  } catch {
    return null;
  }
}
