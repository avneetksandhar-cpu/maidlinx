export const PROFILE_PHOTO_DATA_URL_MAX = 350_000;

const JPEG_DATA_PREFIX = "data:image/jpeg;base64,";

export const PROFILE_PHOTO_MAX_BYTES = Math.floor((PROFILE_PHOTO_DATA_URL_MAX - JPEG_DATA_PREFIX.length) / 4) * 3;

export const PROFILE_PHOTO_FORMATS = "JPEG, PNG, or WebP";

export const HEIC_PHOTO_MESSAGE =
  "This HEIC photo could not be converted. Choose a JPEG or PNG, or take a new photo.";

function sizeNumber(value: number): string {
  const text = value.toFixed(1);
  return text.endsWith(".0") ? text.slice(0, -2) : text;
}

export function formatPhotoSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${sizeNumber(bytes / 1_000_000)} MB`;
  if (bytes >= 1_000) return `${sizeNumber(bytes / 1_000)} KB`;
  return `${bytes} bytes`;
}

export function photoSizeError(selectedBytes: number): string {
  return `This photo is ${formatPhotoSize(selectedBytes)}. The limit is ${formatPhotoSize(PROFILE_PHOTO_MAX_BYTES)}.`;
}

export function profilePhotoHint(): string {
  return `${PROFILE_PHOTO_FORMATS}. Maximum ${formatPhotoSize(PROFILE_PHOTO_MAX_BYTES)}.`;
}

export function isHeicFile(file: { type?: string; name?: string }): boolean {
  const type = (file.type ?? "").toLowerCase();
  const name = (file.name ?? "").toLowerCase();
  return type.includes("heic") || type.includes("heif") || name.endsWith(".heic") || name.endsWith(".heif");
}

export function acceptedPhotoDataUrl(photo: string): boolean {
  return (
    photo.startsWith("data:image/jpeg;base64,")
    || photo.startsWith("data:image/png;base64,")
    || photo.startsWith("data:image/webp;base64,")
  );
}

export function dataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  const payload = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  return Math.floor(payload.length / 4) * 3 - padding;
}
