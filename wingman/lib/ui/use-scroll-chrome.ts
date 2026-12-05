"use client";

import { headerCompact, navHiddenAfterScroll } from "@/lib/ui/scroll-chrome";
import { useEffect, useState } from "react";

export function useScrollChrome() {
  const [compact, setCompact] = useState(false);
  const [navHidden, setNavHidden] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let previousY = window.scrollY;
    let hidden = false;
    let frame = 0;

    function apply() {
      frame = 0;
      const currentY = window.scrollY;
      setCompact(headerCompact(currentY));
      if (!reduce) {
        hidden = navHiddenAfterScroll({ previousY, currentY, hidden });
        setNavHidden(hidden);
      }
      previousY = currentY;
    }

    function onScroll() {
      if (frame) return;
      frame = window.requestAnimationFrame(apply);
    }

    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return { compact, navHidden };
}
