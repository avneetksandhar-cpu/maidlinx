import { EventsDesk } from "@/features/admin/EventsDesk";
import { PhoneDoorList } from "@/features/admin/PhoneDoorList";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Door list — Wingman" };

export default async function AdminDoorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  return (
    <>
      <div className="hidden lg:block">
        <EventsDesk eventId={id} initialDate={query.date} />
      </div>
      <div className="lg:hidden">
        <PhoneDoorList eventId={id} date={query.date} />
      </div>
    </>
  );
}
