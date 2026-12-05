"use client";

import { BookingsDesk } from "@/features/admin/BookingsDesk";
import { Suspense } from "react";

export default function OperatorBookingsPage() {
  return (
    <Suspense fallback={<p className="px-4 py-6 text-[#B7D4EE]">Loading bookings…</p>}>
      <BookingsDesk />
    </Suspense>
  );
}
