import { redirect } from "next/navigation";

export default async function WingmanSelectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/experience/${id}`);
}
