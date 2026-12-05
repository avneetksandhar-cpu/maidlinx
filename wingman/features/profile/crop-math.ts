export const AVATAR_VIEW = 280;
export const AVATAR_MAX_EDGE = 1024;

export function coverScale(width: number, height: number, rotation: number, view = AVATAR_VIEW): number {
  const quarter = ((rotation % 360) + 360) % 360;
  const swapped = quarter === 90 || quarter === 270;
  const rotatedWidth = swapped ? height : width;
  const rotatedHeight = swapped ? width : height;
  if (rotatedWidth < 1 || rotatedHeight < 1) return 1;
  return Math.max(view / rotatedWidth, view / rotatedHeight);
}

export function clampOffset(offset: number, rotatedSize: number, scale: number, view = AVATAR_VIEW): number {
  const max = Math.max(0, (rotatedSize * scale - view) / 2);
  return Math.min(max, Math.max(-max, offset));
}

/** Source pixels across the crop window. Export at this size, never above 1024, never upscaled. */
export function sourcePixelsAcross(scale: number, view = AVATAR_VIEW): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return view / scale;
}

export function avatarExportEdge(sourcePixels: number): number {
  const native = Math.max(1, Math.round(sourcePixels));
  return Math.min(AVATAR_MAX_EDGE, native);
}
