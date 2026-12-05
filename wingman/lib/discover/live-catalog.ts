"use client";

import { useEffect, useRef } from "react";

/** How often an already-open customer screen asks for the saved catalog. */
export const LIVE_CATALOG_MS = 2000;

/**
 * Keep Discover, Search, detail, and checkout in step with the dashboard.
 * Calls the existing no-store catalog routes while the tab is visible.
 * A hidden tab waits, then catches up when it is visible again.
 */
export function useLiveCatalog(refresh: () => void, enabled = true) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      refreshRef.current();
    };
    const timer = window.setInterval(tick, LIVE_CATALOG_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [enabled]);
}
