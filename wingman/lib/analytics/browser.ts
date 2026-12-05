import type { ProductEventName } from "@/lib/analytics/events";

const seen = new Set<string>();

type TrackFields = {
  experienceId?: string | null;
  wingmanId?: string | null;
  bookingId?: string | null;
};

export function trackProductEvent(name: ProductEventName, fields: TrackFields = {}): void {
  try {
    const key = `${name}:${fields.experienceId ?? ""}:${fields.wingmanId ?? ""}:${fields.bookingId ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    try {
      if (sessionStorage.getItem(`wm_${key}`)) return;
      sessionStorage.setItem(`wm_${key}`, "1");
    } catch {
      // Private browsing can block storage. One in-memory record still counts.
    }
    const body = JSON.stringify({
      event: name,
      experienceId: fields.experienceId ?? null,
      wingmanId: fields.wingmanId ?? null,
      bookingId: fields.bookingId ?? null,
      market: "miami",
    });
    void fetch("/api/analytics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // A tracking failure must not block the screen the person is opening.
  }
}
