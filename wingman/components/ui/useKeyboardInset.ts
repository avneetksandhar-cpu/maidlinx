"use client";

import { keyboardOverlap } from "@/lib/ui/keyboard-inset";
import { useEffect } from "react";

/** Keep fixed actions above the iPhone keyboard and scroll the active field into view. */
export function useKeyboardInset() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;

    function apply() {
      if (!viewport) return;
      const overlap = keyboardOverlap(window.innerHeight, viewport.height, viewport.offsetTop);
      root.style.setProperty("--wm-keyboard", `${overlap}px`);
    }

    function onFocusIn(event: Event) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.closest("input, textarea, select")) return;
      window.setTimeout(() => target.scrollIntoView({ block: "center", behavior: "smooth" }), 280);
    }

    apply();
    viewport?.addEventListener("resize", apply);
    viewport?.addEventListener("scroll", apply);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      viewport?.removeEventListener("resize", apply);
      viewport?.removeEventListener("scroll", apply);
      document.removeEventListener("focusin", onFocusIn);
      root.style.removeProperty("--wm-keyboard");
    };
  }, []);
}
