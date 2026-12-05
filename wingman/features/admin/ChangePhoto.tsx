"use client";

import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PersonPhoto } from "@/features/admin/people-ui";
import { nextUploadSeq } from "@/lib/storage/photo-generation";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

function isHeic(file: File) {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return type.includes("heic") || type.includes("heif") || name.endsWith(".heic") || name.endsWith(".heif");
}

async function orientedBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("preview"));
        img.src = url;
      });
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function sourceSize(source: ImageBitmap | HTMLImageElement) {
  if (source instanceof HTMLImageElement) return { width: source.naturalWidth, height: source.naturalHeight };
  return { width: source.width, height: source.height };
}

async function cropCover(source: ImageBitmap | HTMLImageElement, panX: number, panY: number, zoom: number): Promise<File> {
  const size = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare that photo.");
  const { width, height } = sourceSize(source);
  const base = Math.max(size / width, size / height);
  const scale = base * zoom;
  const w = width * scale;
  const h = height * scale;
  ctx.drawImage(source, (size - w) / 2 + panX, (size - h) / 2 + panY, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("Could not prepare that photo.");
  return new File([blob], "profile.jpg", { type: "image/jpeg" });
}

export function ChangePhoto({
  name,
  photoUrl,
  profileId,
  uploadUrl,
  extra,
  onSaved,
}: {
  name: string;
  photoUrl?: string | null;
  profileId: string;
  uploadUrl: string;
  extra?: Record<string, string>;
  onSaved?: (photoUrl: string | null, superseded: boolean) => void;
}) {
  const [preview, setPreview] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cropUrl, setCropUrl] = useState("");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const fileRef = useRef<File | null>(null);
  const sourceRef = useRef<ImageBitmap | HTMLImageElement | null>(null);
  const previewRef = useRef("");
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      if (sourceRef.current && "close" in sourceRef.current) sourceRef.current.close();
    };
  }, []);

  function showPreview(url: string) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = url;
    setPreview(url);
  }

  function closeCrop() {
    if (cropUrl) URL.revokeObjectURL(cropUrl);
    setCropUrl("");
    setPan({ x: 0, y: 0 });
    setZoom(1);
    if (sourceRef.current && "close" in sourceRef.current) sourceRef.current.close();
    sourceRef.current = null;
  }

  function send(file: File) {
    const type = file.type.toLowerCase();
    const heic = isHeic(file);
    const raster = type === "" || type === "image/jpeg" || type === "image/png" || type === "image/webp";
    if (!heic && !raster) {
      setError("Use a JPEG, PNG, WebP, or iPhone HEIC photo. The previous photo is unchanged.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("This photo is too large. The limit is 20 MB. The previous photo is unchanged.");
      return;
    }
    setError("");
    setNotice("");
    if (!heic) showPreview(URL.createObjectURL(file));
    setProgress(0);
    xhrRef.current?.abort();
    const body = new FormData();
    body.set("photo", file);
    body.set("uploadSeq", nextUploadSeq());
    for (const [key, value] of Object.entries(extra ?? {})) body.set(key, value);
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("POST", uploadUrl);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      setProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onerror = () => {
      setProgress(null);
      setPreview("");
      setError("The photo did not upload. The previous photo is unchanged. Retry to try the same photo again.");
    };
    xhr.onload = () => {
      let payload: { error?: string; superseded?: boolean; photoUrl?: string | null } = {};
      try {
        payload = JSON.parse(xhr.responseText) as { error?: string; superseded?: boolean; photoUrl?: string | null };
      } catch {
        payload = {};
      }
      setProgress(null);
      if (xhr.status >= 200 && xhr.status < 300 && !payload.error) {
        setPreview("");
        setNotice(payload.superseded ? "A newer photo is already saved." : "Photo saved.");
        fileRef.current = null;
        onSaved?.(payload.photoUrl ?? photoUrl ?? null, payload.superseded === true);
        return;
      }
      setPreview("");
      setError(payload.error || "The photo did not upload. The previous photo is unchanged. Retry to try the same photo again.");
    };
    xhr.send(body);
  }

  async function openCrop(file: File) {
    setError("");
    setNotice("");
    if (isHeic(file)) {
      fileRef.current = file;
      setNotice("iPhone photos keep their orientation when they save.");
      send(file);
      return;
    }
    try {
      const source = await orientedBitmap(file);
      if (sourceRef.current && "close" in sourceRef.current) sourceRef.current.close();
      sourceRef.current = source;
      const url = URL.createObjectURL(file);
      if (cropUrl) URL.revokeObjectURL(cropUrl);
      setCropUrl(url);
      setPan({ x: 0, y: 0 });
      setZoom(1);
    } catch {
      setError("That photo could not be previewed. The previous photo is unchanged.");
    }
  }

  async function useCrop() {
    const source = sourceRef.current;
    if (!source) return;
    try {
      const file = await cropCover(source, pan.x * 3, pan.y * 3, zoom);
      fileRef.current = file;
      closeCrop();
      send(file);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That photo could not be prepared. The previous photo is unchanged.");
    }
  }

  function choose(file: File | undefined) {
    if (!file) return;
    const type = file.type.toLowerCase();
    const raster = type === "" || type === "image/jpeg" || type === "image/png" || type === "image/webp" || isHeic(file);
    if (!raster) {
      setError("Use a JPEG, PNG, WebP, or iPhone HEIC photo. The previous photo is unchanged.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("This photo is too large. The limit is 20 MB. The previous photo is unchanged.");
      return;
    }
    void openCrop(file);
  }

  const shown = preview || photoUrl || null;
  const label = progress != null ? `Uploading ${progress}%` : photoUrl || preview ? "Change photo" : "Add photo";

  return (
    <div>
      <div className="flex items-center gap-4">
        <PersonPhoto name={name} photoUrl={shown} profileId={profileId} className="h-[76px] w-[76px]" rounded="rounded-full" />
        <div className="flex min-w-0 flex-1 flex-wrap gap-2">
          <label className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-2xl border border-[#7EC8FF]/45 bg-[#082E58] px-4 text-[14px] font-semibold text-white">
            <Camera className="h-4 w-4 text-[#8FD0FF]" aria-hidden />
            {label}
            <input
              type="file"
              accept={ACCEPT}
              className="sr-only"
              aria-label="Photo library"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                choose(file);
              }}
            />
          </label>
          <label className="inline-flex h-12 cursor-pointer items-center rounded-2xl border border-[#7EC8FF]/35 px-4 text-[14px] font-semibold text-[#D5E8F8]">
            Camera
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              aria-label="Camera"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                choose(file);
              }}
            />
          </label>
        </div>
      </div>
      {progress != null ? (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#082E58]" aria-hidden>
          <div className="h-full bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0]" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      {error ? (
        <p data-photo-error className="mt-2 text-[13px] leading-5 text-[#F3B4C4]">
          {error}{" "}
          {fileRef.current ? (
            <button type="button" className="font-semibold underline" onClick={() => fileRef.current && send(fileRef.current)}>
              Retry
            </button>
          ) : null}
        </p>
      ) : null}
      {notice ? <p className="mt-2 text-[13px] text-[#8EE0B0]">{notice}</p> : null}
      {cropUrl ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Crop photo">
          <div className="w-full max-w-md rounded-[28px] border border-[#7EC8FF]/35 bg-[#082E58] p-4 text-white">
            <p className="text-[16px] font-semibold">Crop photo</p>
            <p className="mt-1 text-[13px] text-[#B7D4EE]">Drag to keep the face in frame. The previous photo stays until this one saves.</p>
            <div
              className="relative mx-auto mt-4 aspect-square w-full max-w-[320px] touch-none overflow-hidden rounded-[24px] bg-[#061329]"
              onPointerDown={(event) => {
                dragRef.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const drag = dragRef.current;
                if (!drag) return;
                setPan({ x: drag.panX + (event.clientX - drag.x), y: drag.panY + (event.clientY - drag.y) });
              }}
              onPointerUp={() => {
                dragRef.current = null;
              }}
            >
              <img
                src={cropUrl}
                alt=""
                draggable={false}
                className="h-full w-full object-cover"
                style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
              />
            </div>
            <label className="mt-4 block text-[13px] font-semibold text-[#B7D4EE]">
              Zoom
              <input
                type="range"
                min={1}
                max={2.6}
                step={0.01}
                value={zoom}
                onChange={(event) => setZoom(Number(event.target.value))}
                className="mt-2 w-full"
              />
            </label>
            <div className="mt-4 flex gap-2">
              <button type="button" className="h-12 flex-1 rounded-2xl border border-[#7EC8FF]/40 text-[15px] font-semibold" onClick={closeCrop}>
                Cancel
              </button>
              <button type="button" className="h-12 flex-1 rounded-2xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] text-[15px] font-semibold" onClick={() => void useCrop()}>
                Use photo
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
