/** Distance of a downward pull while the page is already at the top. */
export function pullDistance(startY: number, currentY: number, scrollY: number) {
  if (scrollY > 2) return 0;
  return Math.min(96, Math.max(0, currentY - startY));
}

export function shouldRefresh(distance: number) {
  return distance > 64;
}
