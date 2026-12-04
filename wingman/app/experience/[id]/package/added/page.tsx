"use client";

import { CustomerNav } from "@/components/layout/CustomerNav";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

export default function AddedPage() {
  const router = useRouter();
  const params = useParams();
  const eventId = String(params.id ?? "");

  return (
    <main className="min-h-dvh overflow-x-hidden bg-[#09090D] px-4 pb-28 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
      <div className="mx-auto max-w-[430px]">
        <button type="button" onClick={() => router.push(`/experience/${eventId}`)} className="flex h-11 items-center gap-2 text-sm" aria-label="Back">
          <ArrowLeft size={18} className="pointer-events-none" />
          Back
        </button>
        <p className="mt-8 text-[11px] font-semibold tracking-[0.2em] text-[#FF6FA6]">IN YOUR CART</p>
        <h1 className="mt-3 text-[34px] font-semibold leading-tight tracking-[-0.04em]">Added to Cart!</h1>
        <p className="mt-3 text-sm leading-6 text-[#C8C0B4]">This night is in your cart. Nothing is charged on this screen.</p>
        <div className="mt-8 flex flex-col gap-3">
          <Link href="/cart" className="flex h-12 items-center justify-center rounded-2xl bg-[#FF1478] text-sm font-semibold">
            Go to Cart
          </Link>
          <Link href="/discover" className="flex h-12 items-center justify-center rounded-2xl border border-white/15 text-sm font-semibold">
            Continue Discovering
          </Link>
        </div>
      </div>
      <CustomerNav />
    </main>
  );
}
