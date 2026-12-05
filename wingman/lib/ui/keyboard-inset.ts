/** Pixels the on-screen keyboard covers, from the visual viewport. */
export function keyboardOverlap(innerHeight: number, viewportHeight: number, offsetTop: number) {
  if (!Number.isFinite(innerHeight) || !Number.isFinite(viewportHeight)) return 0;
  return Math.max(0, Math.round(innerHeight - viewportHeight - (Number.isFinite(offsetTop) ? offsetTop : 0)));
}
