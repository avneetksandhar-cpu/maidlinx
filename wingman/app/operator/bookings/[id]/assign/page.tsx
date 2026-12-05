"use client";

import { AssignWingmanDesk } from "@/features/admin/AssignWingmanDesk";
import { Suspense, use } from "react";

export default function AssignWingmanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<p className="px-4 py-6 text-[#B7D4EE]">Loading Wingmen…</p>}>
      <AssignWingmanDesk id={id} />
    </Suspense>
  );
}
