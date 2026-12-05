import { ReportsDesk } from "@/features/admin/ReportsDesk";
import { Suspense } from "react";

export default function ReportsPage() {
  return (
    <Suspense fallback={<p className="px-4 py-6 text-[#B7D4EE]">Loading reports…</p>}>
      <ReportsDesk />
    </Suspense>
  );
}
