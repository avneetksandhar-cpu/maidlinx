"use client";

import { CustomerNav, CUSTOMER_NAV_OFFSET } from "@/components/layout/CustomerNav";
import { ArrowLeft, Check } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";

export function BookingStep({
  title,
  lede,
  onBack,
  step,
  totalSteps = 4,
  children,
}: {
  title: string;
  lede?: string;
  onBack?: () => void;
  /** Wizard position. Date & time is step 2; later booking screens pass 3 and 4. */
  step?: number;
  totalSteps?: number;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <main className="min-h-screen overflow-x-hidden bg-[#09090D] text-white" style={{ paddingBottom: `calc(${CUSTOMER_NAV_OFFSET} + 2rem)` }}>
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#09090D]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-4">
          <button
            type="button"
            onClick={onBack ?? (() => router.back())}
            className="flex h-11 items-center gap-2 rounded-full bg-white/[0.05] px-3 text-sm font-semibold"
            aria-label="Back"
          >
            <ArrowLeft size={17} className="pointer-events-none" />
            Back
          </button>
          <Image src="/brand/logo.png" alt="Wingman" width={34} height={34} />
        </div>
      </header>
      <section className="mx-auto max-w-md px-4 pt-5">
        {step ? <BookingStepProgress step={step} total={totalSteps} /> : null}
        <h1 className="text-3xl font-semibold leading-tight">{title}</h1>
        {lede ? <p className="mt-2 text-sm leading-6 text-white/70">{lede}</p> : null}
        <div className="mt-6">{children}</div>
      </section>
      <CustomerNav />
    </main>
  );
}

function BookingStepProgress({ step, total }: { step: number; total: number }) {
  return (
    <div className="mb-4">
      <p className="text-[13px] text-white/55">
        Step {step} of {total}
      </p>
      <div className="mt-2 flex items-center" aria-hidden>
        {Array.from({ length: total }, (_, index) => {
          const position = index + 1;
          const done = position < step;
          const current = position === step;
          return (
            <span key={position} className="contents">
              {index > 0 ? (
                <span className={`mx-1 h-[2px] flex-1 rounded-full ${position <= step ? "bg-[#ff2d9a]" : "bg-white/15"}`} />
              ) : null}
              {done ? (
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#ff2d9a] text-white">
                  <Check className="h-2.5 w-2.5" />
                </span>
              ) : current ? (
                <span className="h-4 w-4 rounded-full border-[3px] border-[#ff2d9a] shadow-[0_0_12px_rgba(255,45,154,0.8)]" />
              ) : (
                <span className="h-3.5 w-3.5 rounded-full border border-white/30" />
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
