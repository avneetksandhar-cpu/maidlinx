/** Monotonic id embedded in the stored object path so an older upload cannot replace a newer one. */

let clock = 0;

export function nextUploadSeq(now = Date.now()): string {
  const tick = Math.max(clock + 1, now);
  clock = tick;
  return String(tick);
}

export function isUploadSeq(value: string): boolean {
  return /^[0-9]{10,16}$/.test(value);
}

/** Generation baked into `…/{seq}.ext`, ignoring cache-bust query strings. */
export function photoGeneration(url: string | null | undefined): bigint | null {
  const path = String(url ?? "").split(/[?#]/)[0] ?? "";
  const match = path.match(/\/(\d{10,16})\.(?:jpe?g|png|webp)$/i);
  if (!match?.[1]) return null;
  try {
    return BigInt(match[1]);
  } catch {
    return null;
  }
}

/**
 * A missing generation is a legacy path and may be replaced.
 * A numbered upload commits only when it is the same generation or newer.
 */
export function shouldCommitPhoto(currentUrl: string | null | undefined, seq: string | null): boolean {
  if (seq != null && !isUploadSeq(seq)) return false;
  const current = photoGeneration(currentUrl);
  if (seq == null) return current == null;
  if (current == null) return true;
  return current <= BigInt(seq);
}
