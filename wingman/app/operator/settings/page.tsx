import { SettingsDesk } from "@/features/admin/SettingsDesk";
import { Suspense } from "react";

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="px-4 py-6 text-[#B7D4EE]">Loading settings…</p>}>
      <SettingsDesk />
    </Suspense>
  );
}
