import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/http";
import { getSql } from "@/lib/neon";

export const runtime = "nodejs";

/** Public wingman profile. Private documents, email, and screening notes stay off this response. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError("Profile not found.", 404);
  const rows = (await getSql()`
    SELECT id::text AS id, display_name, photo_url, areas, specialties, languages, biography, verification_status
    FROM wingmen
    WHERE id = ${id}::uuid
      AND verification_status = 'verified'
      AND COALESCE(is_test_fixture, false) = false
      AND COALESCE(public_hidden, false) = false
      AND suspended_at IS NULL
      AND NOT ('operator_slot' = ANY(specialties))
    LIMIT 1
  `) as Array<Record<string, unknown>>;
  const row = rows[0];
  if (!row) return jsonError("Profile not found.", 404);
  return NextResponse.json(
    {
      id: row.id,
      displayName: row.display_name ?? "",
      photoUrl: row.photo_url ?? null,
      areas: row.areas ?? [],
      specialties: row.specialties ?? [],
      languages: row.languages ?? [],
      biography: row.biography ?? "",
      verificationStatus: row.verification_status ?? "",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
