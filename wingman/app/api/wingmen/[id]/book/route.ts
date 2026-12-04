import { jsonError, isResponse, requireSession } from "@/lib/api/http";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireSession();
  if (isResponse(user)) return user;
  const { id } = await context.params;
  if (!id) return jsonError("Choose a Wingman.", 400);
  let eventId = "";
  try {
    const body = (await request.json()) as { experienceId?: string };
    eventId = body.experienceId ?? "";
  } catch {
    eventId = "";
  }
  return jsonError(
    eventId
      ? `Continue at /experience/${eventId}. You do not choose a Wingman. This route does not create an unpaid booking.`
      : "Choose a night and pay from the price review. This route does not create an unpaid booking.",
    409,
  );
}
