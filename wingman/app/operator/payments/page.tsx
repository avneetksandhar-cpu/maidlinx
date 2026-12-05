import { PaymentsDesk } from "@/features/admin/PaymentsDesk";
import { Suspense } from "react";

export default function PaymentsPage() {
  return (
    <Suspense fallback={<p className="px-4 py-6 text-[#B7D4EE]">Loading payments…</p>}>
      <PaymentsDesk />
    </Suspense>
  );
}
