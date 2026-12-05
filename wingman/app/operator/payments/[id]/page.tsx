import { PaymentDetail } from "@/features/admin/PaymentDetail";
import { Suspense } from "react";

export default async function PaymentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<p className="px-4 py-6 text-[#B7D4EE]">Loading payment…</p>}>
      <PaymentDetail id={id} />
    </Suspense>
  );
}
