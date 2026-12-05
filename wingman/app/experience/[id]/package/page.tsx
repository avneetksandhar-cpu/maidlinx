import { redirect } from "next/navigation";

/**
 * Legacy "Available Experiences" chooser listed nightclub/dinner/yacht together.
 * Book Now path auto-selects the event's category — send shoppers to details.
 */
export default async function PackageTypePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/experience/${id}`);
}
