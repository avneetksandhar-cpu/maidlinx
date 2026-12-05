import { PhoneDashboard } from "@/features/admin/PhoneDashboard";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Admin — Wingman",
};

export default function AdminPage() {
  return <PhoneDashboard />;
}
