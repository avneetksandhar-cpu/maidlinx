import { PhoneDiscoverListings } from "@/features/admin/PhoneDiscoverListings";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Events & Experiences — Wingman" };

export default function AdminEventsPage() {
  return <PhoneDiscoverListings />;
}
