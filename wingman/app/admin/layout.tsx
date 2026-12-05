import { AdminShell } from "@/components/admin/AdminShell";
import { Suspense } from "react";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#05070b]" />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
