"use client";

import { ProfileAvatar } from "@/features/profile/neon";
import { AVATAR_SOURCE_MAX_BYTES } from "@/lib/profile/avatar-bytes";
import { isHeicFile } from "@/lib/profile/photo-limit";
import { AVATAR_VIEW, avatarExportEdge, clampOffset, coverScale, sourcePixelsAcross } from "@/features/profile/crop-math";
import { Camera, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif";
const RING = "from-[#7EB6E0] via-[#1467B0] to-[#0C2438]";

type Bitmap = ImageBitmap;

export function AvatarPhoto({
  name,
  photoUrl,
  onChange,
  size = 128,
  ringClassName = RING,
}: {
  name: string;
  photoUrl: string | null;
  onChange: (photoUrl: string | null) => void;
  size?: number;
  ringClassName?: string;
}) {
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [bitmap, setBitmap] = useState<Bitmap | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [pending, setPending] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bitmap) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const scale = coverScale(bitmap.width, bitmap.height, rotation) * zoom;
    paint(context, bitmap, bitmap.width, bitmap.height, { rotation, scale, panX: pan.x, panY: pan.y }, AVATAR_VIEW);
  }, [bitmap, zoom, pan, rotation]);

  function closeSheet() {
    if (busy) return;
    setOpen(false);
    setBitmap(null);
    setPending(null);
    setError("");
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    setError("");
    setNote("");
    if (file.size > AVATAR_SOURCE_MAX_BYTES) {
      setError("This photo is over 8 MB. Choose a smaller one.");
      return;
    }
    try {
      const next = await decodeFile(file);
      setBitmap(next);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setRotation(0);
      setPending(null);
      setOpen(true);
    } catch {
      if (!isHeicFile(file)) {
        setError("Use a JPEG, PNG, WebP, or iPhone HEIC photo.");
        return;
      }
      setBusy(true);
      setProgress(8);
      const uploaded = await uploadAvatar(file, setProgress);
      setProgress(null);
      setBusy(false);
      if (!uploaded.ok) {
        setError(uploaded.error || "This HEIC photo could not be converted. Choose a JPEG or PNG, or take a new photo.");
        return;
      }
      onChange(uploaded.photoUrl);
      setNote("Photo saved.");
    }
  }

  function movePan(x: number, y: number, zoomValue = zoom) {
    if (!bitmap) return { x, y };
    const swapped = rotation % 180 !== 0;
    const rotatedWidth = swapped ? bitmap.height : bitmap.width;
    const rotatedHeight = swapped ? bitmap.width : bitmap.height;
    const scale = coverScale(bitmap.width, bitmap.height, rotation) * zoomValue;
    return {
      x: clampOffset(x, rotatedWidth, scale),
      y: clampOffset(y, rotatedHeight, scale),
    };
  }

  async function saveCrop(blob?: Blob) {
    const file = blob ?? pending;
    let cropped = file;
    if (!cropped) {
      if (!bitmap) return;
      setBusy(true);
      setError("");
      try {
        cropped = await exportCrop(bitmap, rotation, zoom, pan.x, pan.y);
        setPending(cropped);
      } catch {
        setBusy(false);
        setError("We couldn't crop that photo. Try again.");
        return;
      }
    }
    setBusy(true);
    setProgress(8);
    const uploaded = await uploadAvatar(cropped, setProgress);
    setProgress(null);
    setBusy(false);
    if (!uploaded.ok) {
      if (uploaded.status === 401) {
        window.location.assign("/auth?next=%2Fprofile");
        return;
      }
      setError(uploaded.error);
      return;
    }
    onChange(uploaded.photoUrl);
    setNote("Photo saved.");
    setPending(null);
    setBitmap(null);
    setOpen(false);
  }

  return (
    <div className="flex flex-col items-center">
      <button type="button" className="relative" onClick={() => setOpen(true)} aria-label="Edit profile photo">
        <ProfileAvatar name={name} photoUrl={photoUrl} size={size} ringClassName={ringClassName} />
        <span className="absolute bottom-1 right-1 flex h-8 w-8 items-center justify-center rounded-full border border-cyan-300/50 bg-[#071422] text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.45)]">
          <Camera size={15} aria-hidden />
        </span>
      </button>
      {note ? <p className="mt-2 text-center text-sm text-white/70" role="status">{note}</p> : null}
      <input ref={libraryRef} type="file" accept={ACCEPT} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void choose(file); }} />
      <input ref={cameraRef} type="file" accept="image/*" capture="user" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void choose(file); }} />
      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70" role="dialog" aria-modal="true" aria-label="Profile photo">
          <div className="w-full max-w-[430px] rounded-t-3xl border border-white/10 bg-[#09090D] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            {bitmap ? (
              <>
                <div
                  className="relative mx-auto mt-2 h-[280px] w-[280px] touch-none overflow-hidden rounded-full border border-[#1467B0]/50"
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                    if (pointers.current.size === 2) {
                      const [a, b] = [...pointers.current.values()];
                      pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, zoom };
                    }
                  }}
                  onPointerMove={(event) => {
                    const previous = pointers.current.get(event.pointerId);
                    if (!previous) return;
                    const next = { x: event.clientX, y: event.clientY };
                    pointers.current.set(event.pointerId, next);
                    if (pointers.current.size >= 2 && pinch.current) {
                      const [a, b] = [...pointers.current.values()];
                      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1;
                      const nextZoom = Math.min(4, Math.max(1, pinch.current.zoom * (distance / pinch.current.distance)));
                      setZoom(nextZoom);
                      setPan((current) => movePan(current.x, current.y, nextZoom));
                      return;
                    }
                    setPan((current) => movePan(current.x + next.x - previous.x, current.y + next.y - previous.y));
                  }}
                  onPointerUp={(event) => {
                    pointers.current.delete(event.pointerId);
                    if (pointers.current.size < 2) pinch.current = null;
                  }}
                  onPointerCancel={(event) => {
                    pointers.current.delete(event.pointerId);
                    pinch.current = null;
                  }}
                >
                  <canvas ref={canvasRef} width={AVATAR_VIEW} height={AVATAR_VIEW} className="h-full w-full" />
                </div>
                <label className="mt-4 block text-xs text-white/55">
                  Zoom
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={0.01}
                    value={zoom}
                    onChange={(event) => {
                      const nextZoom = Number(event.target.value);
                      setZoom(nextZoom);
                      setPan((current) => movePan(current.x, current.y, nextZoom));
                    }}
                    className="mt-2 w-full accent-[#1467B0]"
                  />
                </label>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setRotation((value) => (value + 90) % 360); setPan({ x: 0, y: 0 }); }} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm" disabled={busy}>
                    <RotateCw size={16} /> Rotate
                  </button>
                  <button type="button" onClick={() => void saveCrop()} disabled={busy} className="h-11 rounded-xl bg-gradient-to-r from-blue-700 to-cyan-400 text-sm font-semibold disabled:opacity-40">
                    {busy ? "Saving photo" : "Use photo"}
                  </button>
                </div>
              </>
            ) : (
              <div className="grid gap-1 py-2">
                <SheetButton onClick={() => libraryRef.current?.click()} disabled={busy}>Choose from Library</SheetButton>
                <SheetButton onClick={() => cameraRef.current?.click()} disabled={busy}>Take Photo</SheetButton>
                {photoUrl ? (
                  <p className="px-2 py-3 text-center text-sm text-white/55">
                    A profile photo is required. Choose a new photo to replace it.
                  </p>
                ) : null}
                <SheetButton onClick={closeSheet} disabled={busy}>Cancel</SheetButton>
              </div>
            )}
            {progress !== null ? <p className="py-2 text-center text-xs text-white/60">Uploading {progress}%</p> : null}
            {error ? (
              <div className="pb-2 text-center">
                <p className="text-sm text-[#FF8A8A]">{error}</p>
                {pending ? (
                  <button type="button" onClick={() => void saveCrop(pending)} disabled={busy} className="mt-2 text-sm font-semibold text-[#1467B0]">
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}
            {bitmap ? (
              <button type="button" onClick={closeSheet} disabled={busy} className="mb-2 h-11 w-full text-sm text-white/60">
                Cancel
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SheetButton({ children, onClick, disabled }: { children: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="h-12 w-full rounded-xl text-sm font-semibold text-white disabled:opacity-40">
      {children}
    </button>
  );
}

async function decodeFile(file: File): Promise<ImageBitmap> {
  try {
    const bitmap = await createImageBitmap(file);
    if (bitmap.width < 1 || bitmap.height < 1) throw new Error("empty");
    return bitmap;
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error("decode"));
        element.src = url;
      });
      return await createImageBitmap(image);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function paint(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource,
  width: number,
  height: number,
  frame: { rotation: number; scale: number; panX: number; panY: number },
  size: number,
) {
  const ratio = size / AVATAR_VIEW;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, size, size);
  context.fillStyle = "#09090D";
  context.fillRect(0, 0, size, size);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.save();
  context.translate((AVATAR_VIEW / 2 + frame.panX) * ratio, (AVATAR_VIEW / 2 + frame.panY) * ratio);
  context.rotate((frame.rotation * Math.PI) / 180);
  context.scale(frame.scale * ratio, frame.scale * ratio);
  context.drawImage(image, -width / 2, -height / 2, width, height);
  context.restore();
}

async function exportCrop(image: ImageBitmap, rotation: number, zoom: number, panX: number, panY: number): Promise<Blob> {
  const scale = coverScale(image.width, image.height, rotation) * zoom;
  const edge = avatarExportEdge(sourcePixelsAcross(scale));
  const canvas = document.createElement("canvas");
  canvas.width = edge;
  canvas.height = edge;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  paint(context, image, image.width, image.height, { rotation, scale, panX, panY }, edge);
  let quality = 0.92;
  let blob = await canvasBlob(canvas, quality);
  while (blob && blob.size > 1_200_000 && quality > 0.72) {
    quality -= 0.08;
    blob = await canvasBlob(canvas, quality);
  }
  if (!blob) throw new Error("export");
  return blob;
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality));
}

function uploadAvatar(file: Blob, onProgress: (percent: number) => void) {
  return new Promise<{ ok: true; photoUrl: string } | { ok: false; error: string; status: number }>((resolve) => {
    const body = new FormData();
    body.set("photo", file, "avatar.jpg");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/account/avatar");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onload = () => {
      let payload: { error?: string; photoUrl?: string } = {};
      try {
        payload = JSON.parse(xhr.responseText) as { error?: string; photoUrl?: string };
      } catch {
        payload = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload.photoUrl) {
        resolve({ ok: true, photoUrl: payload.photoUrl });
        return;
      }
      resolve({ ok: false, status: xhr.status, error: payload.error || "We couldn't save that photo. Please try again." });
    };
    xhr.onerror = () => resolve({ ok: false, status: 0, error: "Network error. Your photo was not saved." });
    xhr.send(body);
  });
}
