"use client";

import { ProfileEditor, type ProfileFields } from "@/features/admin/ProfileEditor";
import { peoplePageClass } from "@/features/admin/people-ui";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Wingman } from "@/features/admin/wingman-model";

export default function WingmanEditPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [row, setRow] = useState<Wingman | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [moreNote, setMoreNote] = useState("");
  const [confirming, setConfirming] = useState<null | "hide" | "show" | "suspend" | "reactivate">(null);

  function load() {
    void fetch("/api/operator/wingmen", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("That profile is unavailable.");
        return response.json() as Promise<{ wingmen: Wingman[] }>;
      })
      .then((payload) => {
        const found = (payload.wingmen ?? []).find((item) => item.id === id) ?? null;
        if (!found) throw new Error("That profile is unavailable.");
        setRow(found);
        setError("");
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "That profile is unavailable."));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useLiveCatalog(load);

  if (!row) {
    return (
      <main data-people-screen="edit" className={peoplePageClass}>
        <p className="text-[15px] text-[#B7D4EE]">{error || "Loading profile…"}</p>
      </main>
    );
  }

  const fullName = [row.account_first_name, row.account_last_name].filter(Boolean).join(" ").trim();
  const initial: ProfileFields = {
    fullName: fullName || row.display_name,
    displayName: row.display_name,
    bio: row.biography ?? "",
    phone: row.account_phone ?? "",
    email: row.account_email ?? "",
    photoUrl: row.photo_url ?? null,
    revision: row.updated_at ? String(row.updated_at) : null,
  };

  async function act(action: "hide" | "show" | "suspend" | "reactivate") {
    const response = await fetch("/api/operator/wingmen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, wingmanId: id, reason: reason.trim() }),
    });
    const payload = (await response.json()) as { error?: string };
    setMoreNote(response.ok ? "Saved. This did not change verification." : payload.error || "That did not save.");
    setConfirming(null);
    if (response.ok) load();
  }

  return (
    <ProfileEditor
      backHref={`/operator/wingmen/${id}`}
      backLabel="Profile"
      profileId={id}
      uploadUrl="/api/operator/wingmen"
      uploadExtra={{ wingmanId: id }}
      initial={initial}
      onPhoto={(photoUrl) => setRow((current) => (current ? { ...current, photo_url: photoUrl } : current))}
      onSave={async (fields) => {
        const response = await fetch("/api/operator/wingmen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "profile",
            wingmanId: id,
            displayName: fields.displayName,
            fullName: fields.fullName,
            biography: fields.bio,
            phone: fields.phone,
            contactEmail: fields.email,
            expectedUpdatedAt: fields.revision,
          }),
        });
        const payload = (await response.json()) as { error?: string; emailUnchanged?: boolean; updatedAt?: string | null };
        if (!response.ok) return { ok: false, conflict: response.status === 409, error: payload.error || "That did not save. Your entries are still here. Press Save changes to retry." };
        if (payload.updatedAt) setRow((current) => (current ? { ...current, updated_at: payload.updatedAt } : current));
        return { ok: true, emailUnchanged: payload.emailUnchanged, updatedAt: payload.updatedAt ?? null };
      }}
      more={
        <div>
          <p className="text-[13px] leading-5 text-[#D5E8F8]">Hide, suspend, and reactivate change access. They do not approve this Wingman or replace the screening records on the profile.</p>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} placeholder="Reason, at least 3 characters" className="mt-3 w-full rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 py-2 text-[14px] text-white outline-none" />
          {confirming ? (
            <div className="mt-3 rounded-2xl border border-[#C46B86]/50 p-3">
              <p className="text-[13px]">Confirm {confirming}? This does not change approval or the profile photo.</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="h-11 rounded-2xl border border-[#7EC8FF]/35 px-3 text-[13px] font-semibold" onClick={() => setConfirming(null)}>
                  Cancel
                </button>
                <button type="button" className="h-11 rounded-2xl bg-[#C46B86] px-3 text-[13px] font-semibold text-white" onClick={() => void act(confirming)}>
                  Confirm
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold" onClick={() => setConfirming(row.public_hidden ? "show" : "hide")}>
                {row.public_hidden ? "Show profile" : "Hide profile"}
              </button>
              <button type="button" className="h-11 rounded-xl border border-[#C46B86]/60 px-3 text-[13px] font-semibold text-[#F3B4C4]" onClick={() => setConfirming(row.suspended_at ? "reactivate" : "suspend")}>
                {row.suspended_at ? "Reactivate" : "Suspend"}
              </button>
            </div>
          )}
          {moreNote ? <p className="mt-2 text-[13px]">{moreNote}</p> : null}
        </div>
      }
    />
  );
}
