"use client";

import { ProfileEditor, type ProfileFields } from "@/features/admin/ProfileEditor";
import { peoplePageClass } from "@/features/admin/people-ui";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

type Customer = {
  id: string;
  name: string;
  displayName: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  bio: string | null;
  bioSupported?: boolean;
  photoUrl: string | null;
  status: string;
  city?: string | null;
  updatedAt?: string | null;
};

export default function CustomerEditPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [moreNote, setMoreNote] = useState("");
  const [confirming, setConfirming] = useState(false);

  function load() {
    void fetch(`/api/operator/users?id=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as { user?: Customer; error?: string };
        if (!response.ok || !payload.user) throw new Error(payload.error || "That profile is unavailable.");
        setCustomer(payload.user);
        setError("");
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "That profile is unavailable."));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useLiveCatalog(load);

  if (!customer) {
    return (
      <main data-people-screen="edit" className={peoplePageClass}>
        <p className="text-[15px] text-[#B7D4EE]">{error || "Loading profile…"}</p>
      </main>
    );
  }

  const initial: ProfileFields = {
    fullName: customer.fullName || customer.displayName || customer.name,
    displayName: customer.displayName || customer.name,
    bio: customer.bio ?? "",
    phone: customer.phone ?? "",
    email: customer.email,
    photoUrl: customer.photoUrl,
    revision: customer.updatedAt ?? null,
  };
  const action = customer.status === "Suspended" ? "unsuspend" : "suspend";

  return (
    <ProfileEditor
      backHref={`/operator/users/${id}`}
      backLabel="Profile"
      profileId={id}
      uploadUrl={`/api/operator/profile-photo/${id}`}
      initial={initial}
      showBio={customer.bioSupported === true}
      onPhoto={(photoUrl) => setCustomer((current) => (current ? { ...current, photoUrl } : current))}
      onSave={async (fields) => {
        const body: Record<string, unknown> = {
          action: "update",
          userId: id,
          displayName: fields.displayName,
          fullName: fields.fullName,
          phone: fields.phone,
          contactEmail: fields.email,
          expectedUpdatedAt: fields.revision,
        };
        if (customer.bioSupported) body.bio = fields.bio;
        const response = await fetch("/api/operator/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = (await response.json()) as { error?: string; emailUnchanged?: boolean; updatedAt?: string | null };
        if (!response.ok) return { ok: false, conflict: response.status === 409, error: payload.error || "That did not save. Your entries are still here. Press Save changes to retry." };
        if (payload.updatedAt) setCustomer((current) => (current ? { ...current, updatedAt: payload.updatedAt } : current));
        return { ok: true, emailUnchanged: payload.emailUnchanged, updatedAt: payload.updatedAt ?? null };
      }}
      more={
        <div>
          <p className="text-[13px] leading-5 text-[#D5E8F8]">Suspend and reactivate change sign-in access. They stay separate from the profile fields above and do not cancel bookings.</p>
          {customer.city ? <p className="mt-2 text-[13px] text-[#B7D4EE]">City on file: {customer.city}</p> : null}
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} placeholder="Reason, at least 3 characters" className="mt-3 w-full rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 py-2 text-[14px] text-white outline-none" />
          {confirming ? (
            <div className="mt-3 rounded-2xl border border-[#C46B86]/50 p-3">
              <p className="text-[13px]">{action === "suspend" ? "Suspend this customer? They cannot sign in. Bookings stay as they are." : "Reactivate this customer?"}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="h-11 rounded-2xl border border-[#7EC8FF]/35 px-3 text-[13px] font-semibold" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="h-11 rounded-2xl bg-[#C46B86] px-3 text-[13px] font-semibold text-white"
                  onClick={() => {
                    void (async () => {
                      const response = await fetch("/api/operator/users", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action, userId: id, reason: reason.trim() }),
                      });
                      const payload = (await response.json()) as { error?: string };
                      setMoreNote(response.ok ? (action === "suspend" ? "Suspended." : "Reactivated.") : payload.error || "That did not save.");
                      setConfirming(false);
                      if (response.ok) load();
                    })();
                  }}
                >
                  Confirm
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="mt-3 h-11 rounded-2xl border border-[#C46B86]/60 px-4 text-[14px] font-semibold text-[#F3B4C4]" onClick={() => setConfirming(true)}>
              {customer.status === "Suspended" ? "Reactivate account" : "Suspend account"}
            </button>
          )}
          {moreNote ? <p className="mt-2 text-[13px]">{moreNote}</p> : null}
        </div>
      }
    />
  );
}
