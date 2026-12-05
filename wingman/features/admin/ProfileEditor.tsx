"use client";

import { ChangePhoto } from "@/features/admin/ChangePhoto";
import { fieldClass, peopleGradient, peoplePageClass } from "@/features/admin/people-ui";
import { ChevronDown, ChevronLeft, Settings } from "lucide-react";
import Link from "next/link";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";

export type ProfileFields = {
  fullName: string;
  displayName: string;
  bio: string;
  phone: string;
  email: string;
  photoUrl: string | null;
  revision: string | null;
};

function sameFields(left: ProfileFields, right: ProfileFields) {
  return (
    left.fullName === right.fullName &&
    left.displayName === right.displayName &&
    left.bio === right.bio &&
    left.phone === right.phone &&
    left.email === right.email
  );
}

export function ProfileEditor({
  backHref,
  backLabel,
  profileId,
  uploadUrl,
  uploadExtra,
  initial,
  more,
  showDisplayName = true,
  showBio = true,
  showPhone = true,
  onSave,
  onPhoto,
}: {
  backHref: string;
  backLabel: string;
  profileId: string;
  uploadUrl: string;
  uploadExtra?: Record<string, string>;
  initial: ProfileFields;
  more?: ReactNode;
  showDisplayName?: boolean;
  showBio?: boolean;
  showPhone?: boolean;
  onSave: (fields: ProfileFields) => Promise<{ ok: boolean; error?: string; emailUnchanged?: boolean; updatedAt?: string | null; conflict?: boolean }>;
  onPhoto?: (photoUrl: string | null) => void;
}) {
  const [fields, setFields] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [photoUrl, setPhotoUrl] = useState(initial.photoUrl);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const lock = useRef(false);
  const dirty = !sameFields(fields, baseline);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const signature = `${initial.revision ?? ""}|${initial.fullName}|${initial.displayName}|${initial.bio}|${initial.phone}|${initial.email}|${initial.photoUrl ?? ""}`;
  const applied = useRef(signature);

  useEffect(() => {
    setPhotoUrl(initial.photoUrl);
  }, [initial.photoUrl]);

  useEffect(() => {
    if (applied.current === signature || dirtyRef.current) return;
    applied.current = signature;
    setFields(initial);
    setBaseline(initial);
    setPhotoUrl(initial.photoUrl);
  }, [signature, initial]);

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function set<K extends keyof ProfileFields>(key: K, value: ProfileFields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
    setNotice("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || busy) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await onSave({ ...fields, photoUrl, revision: fields.revision });
      if (!result.ok) {
        setError(result.error || "That did not save. Your entries are still here. Press Save changes to retry.");
        return;
      }
      const next = { ...fields, photoUrl, revision: result.updatedAt ?? fields.revision };
      setFields(next);
      setBaseline(next);
      setNotice(result.emailUnchanged ? "Saved. The sign-in email stays the same until that person confirms it from Email settings." : "Saved.");
    } catch {
      setError("That did not save. Your entries are still here. Press Save changes to retry.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} data-people-screen="edit" data-dirty={dirty ? "yes" : "no"} className={`${peoplePageClass} pb-28`}>
      <div className="mx-auto w-full max-w-[560px]">
        {discardOpen ? (
          <div className="mb-3 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] p-4" role="alertdialog" aria-label="Discard unsaved changes">
            <p className="text-[15px] font-semibold">Discard unsaved changes?</p>
            <p className="mt-1 text-[13px] text-[#B7D4EE]">The profile keeps the last saved values.</p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="h-11 flex-1 rounded-2xl border border-[#7EC8FF]/40 text-[14px] font-semibold" onClick={() => setDiscardOpen(false)}>
                Keep editing
              </button>
              <Link href={backHref} className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-[#C46B86] text-[14px] font-semibold text-white">
                Discard
              </Link>
            </div>
          </div>
        ) : (
          <Link
            href={backHref}
            className="inline-flex min-h-11 items-center gap-1 text-[16px] font-medium text-white"
            onClick={(event) => {
              if (!dirty) return;
              event.preventDefault();
              setDiscardOpen(true);
            }}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
            {backLabel}
          </Link>
        )}
        <h1 className="mt-2 text-[32px] font-bold tracking-[-0.03em]">Edit profile</h1>
        <div className="mt-5">
          <ChangePhoto
            name={fields.displayName || fields.fullName || "Profile"}
            photoUrl={photoUrl}
            profileId={profileId}
            uploadUrl={uploadUrl}
            extra={uploadExtra}
            onSaved={(next) => {
              if (next) {
                setPhotoUrl(next);
                onPhoto?.(next);
              }
            }}
          />
        </div>
        <label className="mt-5 block text-[13px] font-semibold text-[#B7D4EE]">
          Full name
          <input value={fields.fullName} onChange={(event) => set("fullName", event.target.value)} className={fieldClass()} autoComplete="name" />
        </label>
        {showDisplayName ? (
          <label className="mt-4 block text-[13px] font-semibold text-[#B7D4EE]">
            Display name
            <input value={fields.displayName} onChange={(event) => set("displayName", event.target.value)} className={fieldClass()} required minLength={2} />
          </label>
        ) : null}
        {showBio ? (
          <label className="mt-4 block text-[13px] font-semibold text-[#B7D4EE]">
            Bio
            <textarea value={fields.bio} onChange={(event) => set("bio", event.target.value)} rows={3} className={`${fieldClass()} h-auto py-3`} />
          </label>
        ) : null}
        {showPhone ? (
          <label className="mt-4 block text-[13px] font-semibold text-[#B7D4EE]">
            Phone
            <input value={fields.phone} onChange={(event) => set("phone", event.target.value)} className={fieldClass()} inputMode="tel" autoComplete="tel" />
          </label>
        ) : null}
        <label className="mt-4 block text-[13px] font-semibold text-[#B7D4EE]">
          Contact email
          <input value={fields.email} onChange={(event) => set("email", event.target.value)} className={fieldClass()} type="email" autoComplete="email" />
        </label>
        <p className="mt-2 text-[12px] leading-5 text-[#9EC4E4]">Changing the sign-in email uses the confirmation link. This save does not replace it. Phone here is the contact number on the account.</p>
        {more ? (
          <>
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((open) => !open)}
              className="mt-4 flex h-12 w-full items-center justify-between rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-4 text-left text-[15px] font-semibold"
            >
              <span className="inline-flex items-center gap-2">
                <Settings className="h-4 w-4 text-[#8FD0FF]" aria-hidden />
                More options
              </span>
              <ChevronDown className={`h-4 w-4 text-[#9EC4E4] ${moreOpen ? "rotate-180" : ""}`} aria-hidden />
            </button>
            {moreOpen ? <div className="mt-3 rounded-2xl border border-[#7EC8FF]/25 bg-[#0B4C86]/70 p-4">{more}</div> : null}
          </>
        ) : null}
        {error ? (
          <p data-save-error className="mt-3 text-[14px] leading-5 text-[#F3B4C4]">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p data-save-state={notice.startsWith("Saved") ? "saved" : "notice"} className="mt-3 text-[14px] text-[#8EE0B0]">
            {notice}
          </p>
        ) : null}
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#7EC8FF]/20 bg-[#073B68]/95 pl-[72px] backdrop-blur lg:pl-[240px]">
        <div className="mx-auto w-full max-w-[560px] px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <button type="submit" disabled={busy} className={`h-12 w-full rounded-2xl text-[16px] font-semibold disabled:opacity-60 ${peopleGradient}`}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </form>
  );
}
