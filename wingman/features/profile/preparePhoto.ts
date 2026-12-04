import {
  HEIC_PHOTO_MESSAGE,
  isHeicFile,
  PROFILE_PHOTO_DATA_URL_MAX,
  PROFILE_PHOTO_MAX_BYTES,
  photoSizeError,
} from "@/lib/profile/photo-limit";

function drawJpeg(source: CanvasImageSource, width: number, height: number, edge: number, quality: number) {
  const scale = Math.min(1, edge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

export async function prepareProfilePhoto(
  file: File,
  onProgress: (percent: number) => void,
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  onProgress(8);
  const type = file.type.toLowerCase();
  const heic = isHeicFile(file);
  const supported = heic || type === "image/jpeg" || type === "image/png" || type === "image/webp" || type === "";
  if (type && !supported) return { ok: false, error: "Use a JPEG, PNG, WebP, or iPhone HEIC photo." };

  if ((type === "image/jpeg" || type === "image/png") && file.size <= PROFILE_PHOTO_MAX_BYTES) {
    const dataUrl = await readDataUrl(file);
    if (dataUrl.length <= PROFILE_PHOTO_DATA_URL_MAX) {
      onProgress(100);
      return { ok: true, dataUrl };
    }
  }

  onProgress(25);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (isHeicFile(file)) return { ok: false, error: HEIC_PHOTO_MESSAGE };
    if (file.size > PROFILE_PHOTO_MAX_BYTES) return { ok: false, error: photoSizeError(file.size) };
    return { ok: false, error: "Use a JPEG, PNG, WebP, or iPhone HEIC photo." };
  }

  let edge = Math.min(1600, Math.max(bitmap.width, bitmap.height));
  let quality = 0.82;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const dataUrl = drawJpeg(bitmap, bitmap.width, bitmap.height, edge, quality);
    onProgress(30 + attempt * 8);
    if (dataUrl && dataUrl.length <= PROFILE_PHOTO_DATA_URL_MAX) {
      bitmap.close();
      onProgress(100);
      return { ok: true, dataUrl };
    }
    quality = Math.max(0.45, quality - 0.08);
    edge = Math.max(320, Math.round(edge * 0.72));
  }
  bitmap.close();
  return { ok: false, error: photoSizeError(file.size) };
}

function readDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}
