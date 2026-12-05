import { PhoneDoorHub } from "@/features/admin/PhoneDoorHub";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Door list — Wingman" };

export default function OperatorEventsPage() {
  return <PhoneDoorHub />;
}
