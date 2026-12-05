"use client";

import { CopyBookNowRow } from "@/features/admin/CopyBookNowControl";
import { DoorRoster } from "@/features/admin/DoorRoster";
import { safeDeskReturn } from "@/lib/events/phone-desk";
import { useState } from "react";

function str(value: unknown): string {
  return value == null ? "" : String(value);
}

export function EventDeskTools({
  eventId,
  missingPhoto,
  onDuplicated,
  variant = "full",
  returnTo,
}: {
  eventId: string;
  missingPhoto: boolean;
  onDuplicated?: (eventId: string) => void;
  /** door = check-in list. actions = copy and duplicate. full = both. */
  variant?: "full" | "door" | "actions";
  returnTo?: string;
}) {
  const [banner, setBanner] = useState("");
  const [busy, setBusy] = useState(false);
  const showDoor = variant !== "actions";
  const showActions = variant !== "door";
  const back = safeDeskReturn(returnTo) || `/admin/events/${eventId}/door`;

  async function duplicateNextWeek() {
    setBusy(true);
    setBanner("");
    try {
      const response = await fetch("/api/operator/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "duplicate_next_week", eventId }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; eventId?: string; published?: boolean };
      if (!response.ok || payload.error || !payload.eventId) {
        throw new Error(payload.error || "Could not copy this event.");
      }
      if (payload.published === true) throw new Error("The copy was published. It should have stayed a draft.");
      setBanner("Copied for next week. This draft is unpublished.");
      onDuplicated?.(str(payload.eventId));
    } catch (reason) {
      setBanner(reason instanceof Error ? reason.message : "Could not copy this event.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {showActions && missingPhoto ? (
        <p className="rounded-xl border border-amber-300/40 bg-amber-400/10 px-3 py-2 text-[13px] text-amber-100" role="status">
          Missing photo. You can still publish this draft.
        </p>
      ) : null}
      {showActions ? (
        <CopyBookNowRow
          eventId={eventId}
          copyClassName="h-11 rounded-xl border border-white/15 text-[14px] font-semibold"
          duplicate={
            <button
              type="button"
              data-duplicate-week
              disabled={busy}
              onClick={() => void duplicateNextWeek()}
              className="h-auto min-h-11 w-full whitespace-normal rounded-xl border border-white/15 px-2 text-center text-[13px] font-semibold leading-tight disabled:opacity-50"
            >
              {busy ? "Copying…" : "Duplicate for next week"}
            </button>
          }
        />
      ) : null}
      {banner ? <p className="text-[13px] text-white/70">{banner}</p> : null}
      {showDoor ? <DoorRoster eventId={eventId} returnTo={back} showTitle /> : null}
    </div>
  );
}
