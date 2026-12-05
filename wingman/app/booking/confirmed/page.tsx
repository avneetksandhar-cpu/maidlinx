import { BookingConfirmed } from "@/features/booking/BookingConfirmed";
import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Booking confirmed — Wingman" };

export default function BookingConfirmedPage() {
  return (
    <Suspense>
      <BookingConfirmed />
    </Suspense>
  );
}
