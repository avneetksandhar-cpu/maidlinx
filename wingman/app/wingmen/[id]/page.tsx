import { PublicWingman } from "@/features/wingmen/PublicWingman";
import { listPublicWingmen } from "@/lib/marketplace/service";
import { notFound } from "next/navigation";

export default async function PublicWingmanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rows = await listPublicWingmen();
  const row = rows.find((item) => String(item.id) === id);
  if (!row) notFound();
  const fullName = String(row.display_name ?? "");
  return (
    <PublicWingman
      initial={{
        id,
        displayName: fullName,
        photoUrl: row.photo_url ? String(row.photo_url) : null,
        areas: Array.isArray(row.areas) ? row.areas.map(String) : [],
        specialties: Array.isArray(row.specialties) ? row.specialties.map(String) : [],
        languages: Array.isArray(row.languages) ? row.languages.map(String) : [],
        biography: row.biography ? String(row.biography) : "",
        verified: String(row.verification_status) === "verified",
      }}
    />
  );
}
