import { MobileEventEditor } from "@/features/admin/MobileEventEditor";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Add event — Wingman" };

export default function AddAdminEventPage() {
  return <MobileEventEditor mode="create" />;
}
