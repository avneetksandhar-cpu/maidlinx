/**
 * Display a stored `events.local_time_text` on the place page.
 *
 * The column holds either a 24-hour clock ("20:00", "20:00:00") or an already
 * formatted 12-hour string ("8:00 PM"). Only the 24-hour form may be converted;
 * a 12-hour string must pass through untouched, otherwise "8:00 PM" would be
 * re-read as hour 8 and rendered as "8:00 AM".
 */
export function formatNightTime(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return trimmed;
  const hour = Number(match[1]);
  const mer = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${match[2]} ${mer}`;
}
