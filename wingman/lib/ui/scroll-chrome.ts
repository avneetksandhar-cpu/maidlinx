/** Hide the tab bar while moving down the page. Bring it back when moving up or near the top. */
export function navHiddenAfterScroll(args: {
  previousY: number;
  currentY: number;
  hidden: boolean;
}): boolean {
  const delta = args.currentY - args.previousY;
  if (args.currentY < 32) return false;
  if (delta > 10) return true;
  if (delta < -10) return false;
  return args.hidden;
}

export function headerCompact(scrollY: number) {
  return scrollY > 24;
}
