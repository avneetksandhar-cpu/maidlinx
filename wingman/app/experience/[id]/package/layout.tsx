"use client";

import ScreenTransition from "@/components/ScreenTransition";
import { AnimatePresence } from "framer-motion";
import { usePathname } from "next/navigation";

export default function PackageLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <main className="min-h-[100dvh] bg-[#05070B]">
      <AnimatePresence mode="wait">
        <ScreenTransition key={pathname}>{children}</ScreenTransition>
      </AnimatePresence>
    </main>
  );
}
