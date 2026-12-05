import { NextResponse } from "next/server";
import { isResponse, jsonError, requireSession } from "@/lib/api/http";
import { listEmergencyContacts } from "@/lib/account/queries";
import { withUserContext } from "@/lib/db";
import { readCustomerProfile, writeCustomerProfile } from "@/lib/profile/store";

export const runtime = "nodejs";

function profilePayload(
  user: { id: string; role: string },
  profile: Awaited<ReturnType<typeof readCustomerProfile>>,
) {
  return {
    id: user.id,
    displayName: profile.displayName,
    firstName: profile.firstName,
    lastName: profile.lastName,
    email: profile.email,
    phone: profile.phone,
    city: profile.city,
    dateOfBirth: profile.dateOfBirth,
    photoUrl: profile.photoUrl,
    pendingEmail: profile.pendingEmail,
    verified: profile.verified,
    memberSince: profile.memberSince,
    language: profile.language,
    currency: profile.currency,
    profileComplete: profile.profileComplete,
    missingFields: profile.missingFields,
    role: user.role,
  };
}

export async function GET() {
  const user = await requireSession();
  if (isResponse(user)) return user;

  try {
    const profile = await readCustomerProfile(user);
    const emergencyContacts = await withUserContext(user, (client) =>
      listEmergencyContacts(client, user.id),
    );
    return NextResponse.json(
      {
        profile: profilePayload(user, profile),
        emergencyContacts,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "Could not load your account." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const user = await requireSession();
  if (isResponse(user)) return user;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError("Invalid request.", 400);
  }

  try {
    const result = await writeCustomerProfile(user, body);
    if (!result.ok) return jsonError(result.error, 400);
    return NextResponse.json({ profile: profilePayload(user, result.profile) });
  } catch {
    return jsonError("Could not save your profile.", 503);
  }
}
