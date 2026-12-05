const KEY = "wm_booking_back";

/** Remember the event or Discover page that opened Choose date & time. */
export function rememberBookingOrigin(eventId: string, href: string) {
  if (typeof window === "undefined") return;
  const safe = href === "/discover" || href === `/experience/${eventId}` ? href : `/experience/${eventId}`;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ eventId, href: safe }));
  } catch {
    /* storage can be blocked; the event page remains the fallback */
  }
}

/** Where date & time should return. Never a later booking step. */
export function bookingOrigin(eventId: string): string {
  const fallback = `/experience/${eventId}`;
  if (typeof window === "undefined") return fallback;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { eventId?: string; href?: string };
    if (parsed.eventId !== eventId) return fallback;
    if (parsed.href === "/discover" || parsed.href === fallback) return parsed.href;
  } catch {
    /* ignore unreadable storage */
  }
  return fallback;
}
