import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { readSchedule, validateSchedule, type EventSchedule } from "@/lib/events/availability";
import { applyEventAvailability, saveEventAvailability, slotDemandForEvents } from "@/lib/events/availability-store";
import { listEventDoor, setEventDoorCheckIn, slotGuestCountsForEvents } from "@/lib/events/door";
import {
  archiveOperatorEvent,
  deleteOperatorEvent,
  pauseOperatorEvent,
  resumeOperatorEvent,
  duplicateOperatorEvent,
  listOperatorEvents,
  mergeOperatorEvents,
  publishOperatorEvent,
  setOperatorEventPhoto,
  unmergeOperatorEvent,
  unpublishOperatorEvent,
  updateOperatorEvent,
} from "@/lib/events/ops";
import { isUploadSeq, nextUploadSeq, photoGeneration } from "@/lib/storage/photo-generation";
import { deleteVenuePhotoObject, storeVersionedPhoto, supabaseStorageConfigured } from "@/lib/storage/venue-photo";
import { after, NextResponse } from "next/server";
import { scheduleListingSaved } from "@/lib/places/schedule-pipeline";

export const runtime = "nodejs";

type Phase2Fields = {
  description?: string | null;
  localDate?: string;
  startTime?: string;
  endsAt?: string | null;
  endTime?: string | null;
  capacity?: number | null;
  bookingCutoffAt?: string | null;
  priceType?: "per_person" | "per_booking" | null;
  maxGuests?: number | null;
  includedCopy?: string | null;
  extrasCopy?: string | null;
  venueId?: string;
};

function nullableInt(value: unknown): number | null | undefined | typeof Number.NaN {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : Number.NaN;
}

function nullableText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return String(value);
}

/** Reads Phase 2 listing fields. Absent key = unchanged; null / "" = clear. */
function readPhase2Fields(
  body: Record<string, unknown>,
): { fields: Phase2Fields } | { error: string } {
  const fields: Phase2Fields = {};
  const capacity = nullableInt(body.capacity);
  if (capacity !== undefined) {
    if (Number.isNaN(capacity)) return { error: "Capacity must be a whole number." };
    fields.capacity = capacity;
  }
  const maxGuests = nullableInt(body.maxGuests);
  if (maxGuests !== undefined) {
    if (Number.isNaN(maxGuests)) return { error: "Max guests must be 1 or 2." };
    fields.maxGuests = maxGuests;
  }
  if (body.priceType !== undefined) {
    if (body.priceType === null || body.priceType === "") fields.priceType = null;
    else if (body.priceType === "per_person" || body.priceType === "per_booking") {
      fields.priceType = body.priceType;
    } else return { error: "Price type must be per_person or per_booking." };
  }
  const description = nullableText(body.description);
  if (description !== undefined) fields.description = description;
  const includedCopy = nullableText(body.includedCopy);
  if (includedCopy !== undefined) fields.includedCopy = includedCopy;
  const extrasCopy = nullableText(body.extrasCopy);
  if (extrasCopy !== undefined) fields.extrasCopy = extrasCopy;
  if (body.bookingCutoffAt !== undefined) {
    fields.bookingCutoffAt = body.bookingCutoffAt ? String(body.bookingCutoffAt) : null;
  }
  if (body.endsAt !== undefined) fields.endsAt = body.endsAt ? String(body.endsAt) : null;
  if (body.endTime !== undefined) fields.endTime = body.endTime ? String(body.endTime) : null;
  if (body.localDate) fields.localDate = String(body.localDate).trim();
  if (body.startTime) fields.startTime = String(body.startTime).trim();
  if (body.venueId) fields.venueId = String(body.venueId).trim();
  return { fields };
}

function scheduleFromBody(body: Record<string, unknown>): EventSchedule | { error: string } {
  const parsed = readSchedule(body.availability);
  if (!parsed) return { error: "Add a date and time schedule." };
  const valid = validateSchedule(parsed);
  if (!valid.ok) return { error: valid.error };
  return valid.value;
}

export async function GET(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const url = new URL(request.url);
  const door = url.searchParams.get("door");
  if (door) {
    try {
      const list = await listEventDoor(user, door);
      return NextResponse.json(list);
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "Door list could not load.", 400);
    }
  }
  const data = await listOperatorEvents(user);
  const demand = url.searchParams.get("demand") === "1";
  const eventIds = (data.events ?? []).map((event) => String((event as { id?: string }).id ?? ""));
  const slotDemand = demand ? await slotDemandForEvents(eventIds) : undefined;
  const guestCounts = demand ? await slotGuestCountsForEvents(user, eventIds) : undefined;
  return NextResponse.json({
    ...data,
    storageConfigured: supabaseStorageConfigured(),
    ...(slotDemand ? { slotDemand } : {}),
    ...(guestCounts ? { guestCounts } : {}),
  });
}

export async function POST(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const type = request.headers.get("content-type") ?? "";

  try {
    if (type.includes("multipart/form-data")) {
      const form = await request.formData();
      const eventId = String(form.get("eventId") ?? "");
      const file = form.get("photo");
      if (!/^[0-9a-f-]{36}$/i.test(eventId) || !(file instanceof File)) {
        return jsonError("Choose an event and a photo.", 400);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request.signal.aborted) return jsonError("Upload interrupted. The previous photo is unchanged.", 400);
      const uploadSeq = String(form.get("uploadSeq") ?? "");
      const seq = isUploadSeq(uploadSeq) ? uploadSeq : nextUploadSeq();
      const stored = await storeVersionedPhoto({ kind: "events", id: eventId, seq, bytes });
      if (!stored.ok) return jsonError(stored.error, 400);
      if (request.signal.aborted) {
        await deleteVenuePhotoObject({ photoUrl: stored.photoUrl });
        return jsonError("Upload interrupted. The previous photo is unchanged.", 400);
      }
      const committed = await setOperatorEventPhoto(user, eventId, stored.photoUrl, seq);
      if (!committed.applied) {
        await deleteVenuePhotoObject({ photoUrl: stored.photoUrl });
        return NextResponse.json({ ok: true, superseded: true, photoUrl: null, backend: stored.backend });
      }
      return NextResponse.json({
        ok: true,
        photoUrl: stored.photoUrl,
        backend: stored.backend,
        storageConfigured: stored.backend === "supabase",
      });
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonError("Invalid request.", 400);
    }
    const action = String(body.action ?? "");

    if (action === "door_checkin") {
      const field = body.field === "arrived" || body.field === "id_shown" ? body.field : "";
      if (!field || typeof body.mark !== "boolean") return jsonError("Choose arrived or ID shown.", 400);
      await setEventDoorCheckIn(user, {
        eventId: String(body.eventId ?? ""),
        requestId: String(body.requestId ?? ""),
        field,
        mark: body.mark,
      });
      const list = await listEventDoor(user, String(body.eventId ?? ""));
      return NextResponse.json({ ok: true, ...list });
    }
    if (action === "publish") {
      await publishOperatorEvent(user, String(body.eventId));
      return NextResponse.json({ ok: true, published: true, bookable: false });
    }
    if (action === "unpublish") {
      await unpublishOperatorEvent(user, String(body.eventId));
      return NextResponse.json({ ok: true, published: false });
    }
    if (action === "archive" || action === "remove") {
      await archiveOperatorEvent(user, String(body.eventId));
      return NextResponse.json({ ok: true, archived: true });
    }
    if (action === "delete") {
      await deleteOperatorEvent(user, String(body.eventId));
      return NextResponse.json({ ok: true, deleted: true });
    }
    if (action === "pause") {
      await pauseOperatorEvent(user, String(body.eventId));
      return NextResponse.json({ ok: true, paused: true });
    }
    if (action === "resume") {
      await resumeOperatorEvent(user, String(body.eventId));
      return NextResponse.json({ ok: true, paused: false });
    }
    if (action === "duplicate" || action === "duplicate_next_week") {
      const localDate = body.localDate ? String(body.localDate).trim() : undefined;
      const result = await duplicateOperatorEvent(user, String(body.eventId), {
        localDate: action === "duplicate_next_week" ? undefined : localDate,
        shiftDays: action === "duplicate_next_week" ? 7 : undefined,
      });
      return NextResponse.json({
        ok: true,
        duplicated: true,
        published: false,
        eventId: result.id,
        externalId: result.externalId,
        note:
          action === "duplicate_next_week"
            ? "Draft copied for next week. It is unpublished and has no bookings."
            : "Duplicate created as a draft. Review it, then Approve and Publish.",
      });
    }
    if (action === "set_photo_url") {
      const photoUrl = body.photoUrl == null ? null : String(body.photoUrl);
      const committed = await setOperatorEventPhoto(
        user,
        String(body.eventId),
        photoUrl,
        photoUrl ? photoGeneration(photoUrl)?.toString() ?? null : null,
        true,
      );
      return NextResponse.json({ ok: true, applied: committed.applied, superseded: !committed.applied });
    }
    if (action === "clear_photo") {
      await setOperatorEventPhoto(user, String(body.eventId), null);
      return NextResponse.json({ ok: true });
    }
    if (action === "update" || action === "approve" || action === "reject" || action === "cancel") {
      const experienceCategoryRaw =
        body.experienceCategory === null
          ? null
          : body.experienceCategory
            ? String(body.experienceCategory)
            : undefined;
      const experienceCategory =
        experienceCategoryRaw === undefined
          ? undefined
          : experienceCategoryRaw === null
            ? null
            : experienceCategoryRaw === "nightclub" ||
                experienceCategoryRaw === "dinner" ||
                experienceCategoryRaw === "yacht" ||
                experienceCategoryRaw === "pool_party"
              ? experienceCategoryRaw
              : undefined;
      if (body.experienceCategory != null && experienceCategory === undefined) {
        return jsonError("Experience category must be nightclub, dinner, yacht, or pool party.", 400);
      }
      const phase2 = readPhase2Fields(body);
      if ("error" in phase2) return jsonError(phase2.error, 400);
      await updateOperatorEvent(user, {
        ...phase2.fields,
        eventId: String(body.eventId),
        name: body.name ? String(body.name) : undefined,
        officialSourceUrl: body.officialSourceUrl ? String(body.officialSourceUrl) : undefined,
        neighborhood: body.neighborhood ? String(body.neighborhood) : undefined,
        atmosphere: body.atmosphere ? String(body.atmosphere) : undefined,
        dressCode: body.dressCode ? String(body.dressCode) : undefined,
        estimatedSpendText: body.estimatedSpendText ? String(body.estimatedSpendText) : undefined,
        ageRequirement: body.ageRequirement ? String(body.ageRequirement) : undefined,
        musicGenre: body.musicGenre ? String(body.musicGenre) : undefined,
        internalNotes: body.internalNotes ? String(body.internalNotes) : undefined,
        category: body.category ? String(body.category) : undefined,
        experienceCategory,
        experiencePriceCents:
          body.experiencePriceCents === null
            ? null
            : body.experiencePriceCents != null
              ? Number(body.experiencePriceCents)
              : undefined,
        experienceCurrency: body.experienceCurrency ? String(body.experienceCurrency) : undefined,
        // Approve ≠ publish. This only marks import review.
        importStatus:
          action === "approve" ? "approved" : action === "reject" ? "rejected" : undefined,
        cancel: action === "cancel",
        cancelReason: body.cancelReason ? String(body.cancelReason) : undefined,
      });
      // Reject also pulls a live Discover listing so it is not a dead end.
      if (action === "reject") {
        try {
          await unpublishOperatorEvent(user, String(body.eventId));
        } catch {
          // Not discovery_ready — reject still applied above.
        }
      }
      if (action === "update" || action === "approve") {
        const savedId = String(body.eventId);
        after(() => scheduleListingSaved(savedId));
      }
      return NextResponse.json({
        ok: true,
        published: false,
        note:
          action === "approve"
            ? "Import approved. Click Publish to show this listing in Discover."
            : action === "reject"
              ? "Rejected. Unpublished from Discover when it was live."
              : undefined,
      });
    }
    if (action === "save_availability" || action === "clear_availability") {
      const eventId = String(body.eventId ?? "");
      const schedule =
        action === "clear_availability"
          ? { bookingEnabled: body.bookingEnabled === true, slots: [] }
          : scheduleFromBody(body);
      if ("error" in schedule) return jsonError(schedule.error, 400);
      const saved = await saveEventAvailability(user, eventId, schedule);
      return NextResponse.json({ ok: true, availability: saved });
    }
    if (action === "apply_availability") {
      const schedule = scheduleFromBody(body);
      if ("error" in schedule) return jsonError(schedule.error, 400);
      const eventIds = Array.isArray(body.eventIds) ? body.eventIds.map((id) => String(id)) : [];
      const sourceId = String(body.eventId ?? "");
      const result = await applyEventAvailability(user, [sourceId, ...eventIds], schedule);
      return NextResponse.json({ ok: true, ...result });
    }
    if (action === "merge") {
      await mergeOperatorEvents(user, String(body.keepId), String(body.dropId));
      return NextResponse.json({ ok: true });
    }
    if (action === "unmerge") {
      const id = await unmergeOperatorEvent(
        user,
        String(body.eventId),
        String(body.sourceSlug),
        String(body.externalId),
      );
      return NextResponse.json({ ok: true, eventId: id });
    }
    return jsonError("Unknown action.", 400);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Action failed.", 400);
  }
}
