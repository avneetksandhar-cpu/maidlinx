import { AdminShell } from "@/components/admin/AdminShell";
import { Suspense } from "react";

export default function OperatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-black" />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
