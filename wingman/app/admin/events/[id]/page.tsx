import { EventsDesk } from "@/features/admin/EventsDesk";
import { MobileEventEditor } from "@/features/admin/MobileEventEditor";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Edit event — Wingman" };

export default async function EditAdminEventPage({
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
        <MobileEventEditor mode="edit" eventId={id} />
      </div>
    </>
  );
}
