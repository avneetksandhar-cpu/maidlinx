import { redirect } from "next/navigation";

/** Legacy multi-experience chooser — auto-route to details with the event's category fare. */
export default async function ChooseOptionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/experience/${id}`);
}
