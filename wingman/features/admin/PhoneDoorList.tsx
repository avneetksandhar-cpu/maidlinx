"use client";

import { EventDeskTools } from "@/features/admin/EventDeskTools";
import { PhoneAdminHeader } from "@/features/admin/PhoneAdminChrome";

export function PhoneDoorList({ eventId, date }: { eventId: string; date?: string }) {
  const safeDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
  const backHref = safeDate ? `/admin/events/${eventId}?step=times&date=${safeDate}` : "/admin";
  const returnTo = safeDate
    ? `/admin/events/${eventId}?step=times&date=${safeDate}`
    : `/admin/events/${eventId}/door`;

  return (
    <div className="mx-auto min-h-dvh w-full max-w-[430px] overflow-x-hidden bg-[#070b16] pb-[calc(5.5rem+env(safe-area-inset-bottom))] text-white">
      <PhoneAdminHeader backHref={backHref} />
      <div className="px-4 pt-4">
        <h1 className="text-[34px] font-semibold leading-none tracking-tight">Door list</h1>
        <div className="mt-4">
          <EventDeskTools eventId={eventId} missingPhoto={false} variant="door" returnTo={returnTo} />
        </div>
      </div>
    </div>
  );
}
