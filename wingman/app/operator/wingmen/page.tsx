"use client";

import { recordFormFromRow } from "@/lib/operator/host-record";
import { nextUploadSeq } from "@/lib/storage/photo-generation";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

function checkLabel(status: string | null): string {
  if (status === "exempt") return "exempt, not passed";
  return status ?? "empty";
}

type Wingman = {
  id: string;
  display_name: string;
  photo_url?: string | null;
  account_email: string | null;
  verification_status: string;
  suspended_at: string | null;
  public_hidden: boolean;
  identity_verified: boolean | null;
  identity_status: string | null;
  age_verified: boolean;
  background_check_status: string | null;
  interview_status: string | null;
  training_status: string | null;
  agreement_signed: boolean | null;
  admin_approved: boolean | null;
  screening_bookable: boolean;
  owner_operated?: boolean;
  availability_days: number;
  availability_weekdays: number[] | null;
  availability_start: number | null;
  availability_end: number | null;
  upcoming_bookings: number;
  languages: string[];
  specialties: string[];
};

type Filter = "all" | "pending" | "verified" | "bookable" | "suspended" | "hidden";

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "bookable", label: "Available" },
  { key: "pending", label: "Pending approval" },
  { key: "all", label: "All" },
];

function matches(row: Wingman, filter: Filter): boolean {
  switch (filter) {
    case "pending":
      return row.verification_status === "pending" || (row.admin_approved !== true && !row.screening_bookable);
    case "verified":
      return row.verification_status === "verified";
    case "bookable":
      return row.screening_bookable && !row.suspended_at && !row.public_hidden;
    case "suspended":
      return row.suspended_at != null;
    case "hidden":
      return row.public_hidden;
    default:
      return true;
  }
}

function statusTone(status: string): string {
  if (status === "verified") return "border-emerald-300/30 bg-emerald-300/10 text-emerald-200";
  if (status === "pending") return "border-amber-300/30 bg-amber-300/10 text-amber-200";
  if (status === "suspended") return "border-red-300/30 bg-red-400/10 text-red-200";
  return "border-white/15 bg-white/[0.05] text-white/55";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0].slice(0, 1) + parts[parts.length - 1].slice(0, 1)).toUpperCase();
}

export default function OperatorWingmenPage() {
  const [rows, setRows] = useState<Wingman[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [selected, setSelected] = useState<string>("");

  function load() {
    void fetch("/api/operator/wingmen")
      .then(async (response) => {
        if (!response.ok) throw new Error("Wingmen are unavailable.");
        return response.json() as Promise<{ wingmen: Wingman[] }>;
      })
      .then((payload) => setRows(payload.wingmen ?? []))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Wingmen are unavailable."));
  }

  useEffect(() => {
    load();
  }, []);

  async function act(event: FormEvent, wingmanId: string, action: string) {
    event.preventDefault();
    setMessage("");
    const response = await fetch("/api/operator/wingmen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wingmanId, action, reason }),
    });
    const payload = (await response.json()) as { error?: string };
    setMessage(response.ok ? "Saved. This did not change verification." : payload.error ?? "That did not save.");
    if (response.ok) load();
  }

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => matches(row, filter) && (needle === "" || row.display_name.toLowerCase().includes(needle) || (row.account_email ?? "").toLowerCase().includes(needle)));
  }, [rows, query, filter]);

  const bookableCount = rows.filter((row) => row.screening_bookable && !row.suspended_at && !row.public_hidden).length;
  const suspendedCount = rows.filter((row) => row.suspended_at != null).length;

  return (
    <main className="mx-auto min-h-dvh max-w-[440px] bg-[#070B14] px-4 py-4 text-[#F7F4EF] lg:max-w-[760px]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.03em]">Wingmen</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/55">
            {rows.length} on file · {bookableCount} bookable · {suspendedCount} suspended. Creating a profile does not verify
            anyone. Suspend or hide does not approve them.
          </p>
        </div>
      </header>

      <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name or email"
          className="h-11 w-full rounded-xl border border-white/15 bg-transparent px-3 text-sm outline-none placeholder:text-white/25 focus:border-[#0088FF]/60"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`inline-flex h-11 items-center rounded-full border px-3.5 text-xs font-medium transition ${
                filter === item.key
                  ? "border-[#FF2D78]/55 bg-[#FF2D78]/15 text-[#FFFFFF]"
                  : "border-white/15 text-white/55 hover:border-white/30"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="mt-4 block text-xs text-white/40">
          Reason for the next action
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Written here before Hide, Suspend, or Reactivate"
            className="mt-1.5 h-11 w-full rounded-xl border border-white/15 bg-transparent px-3 text-sm text-[#FFFFFF] outline-none placeholder:text-white/25 focus:border-[#0088FF]/60"
          />
        </label>
      </div>

      <form
        className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void (async () => {
            setMessage("");
            const response = await fetch("/api/operator/wingmen", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "create", email, displayName }),
            });
            const payload = (await response.json()) as { error?: string; created?: boolean; verificationStatus?: string };
            setMessage(response.ok ? (payload.created ? "Pending profile created. It is not verified." : "A profile already exists and was left unchanged.") : payload.error ?? "That did not save.");
            if (response.ok) load();
          })();
        }}
      >
        <h2 className="text-base font-semibold">Create a pending Wingman profile</h2>
        <p className="mt-1 text-xs leading-5 text-white/40">Links an existing account. Owner access stays separate. This does not verify, make bookable, or add availability.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Account email" className="h-11 rounded-xl border border-white/15 bg-transparent px-3 text-sm outline-none" />
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Name customers should see" className="h-11 rounded-xl border border-white/15 bg-transparent px-3 text-sm outline-none" />
        </div>
        <button type="submit" className="mt-3 h-12 rounded-xl bg-[#FF2D78] px-4 text-[15px] font-semibold text-white">Create pending profile</button>
      </form>

      {error ? <p className="mt-4 rounded-xl border border-red-300/20 bg-red-400/10 px-4 py-3 text-sm text-red-200">{error}</p> : null}
      {message ? <p className="mt-4 rounded-xl border border-[#0088FF]/25 bg-[#0088FF]/10 px-4 py-3 text-sm text-[#0088FF]">{message}</p> : null}

      {visible.length === 0 && !error ? (
        <p className="mt-6 text-sm text-white/55">{rows.length === 0 ? "No Wingman profiles on file." : "No Wingmen match this filter."}</p>
      ) : null}

      <ul className="mt-5 grid gap-3 lg:grid-cols-2">
        {visible.map((row) => (
          <li key={row.id} className={`rounded-2xl border bg-[#121826] p-4 ${selected === row.id ? "border-[#FF2D78]/50" : "border-white/10"}`}>
            <div className="flex items-start gap-3">
              {row.photo_url ? (
                <img src={row.photo_url} alt="" className="h-14 w-14 shrink-0 rounded-2xl object-cover" />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#1C2433] text-sm font-semibold text-white">
                  {initials(row.display_name)}
                </span>
              )}
              <ProfilePhotoForm
                wingmanId={row.id}
                onSaved={(text) => {
                  setMessage(text);
                  load();
                }}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-semibold">{row.display_name}</p>
                <p className="truncate text-xs text-white/55">{row.account_email ?? "No account email"}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusTone(row.verification_status)}`}>
                    {row.verification_status}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      row.screening_bookable ? "border-emerald-300/30 bg-emerald-300/10 text-emerald-200" : "border-white/15 bg-white/[0.05] text-white/45"
                    }`}
                  >
                    {row.screening_bookable ? "Bookable" : "Not bookable"}
                  </span>
                  {row.owner_operated ? (
                    <span className="rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-white/70">
                      Owner exemption. Identity and background are not verified.
                    </span>
                  ) : null}
                  {row.suspended_at ? (
                    <span className="rounded-full border border-red-300/30 bg-red-400/10 px-2 py-0.5 text-[11px] font-medium text-red-200">Suspended</span>
                  ) : null}
                  {row.public_hidden ? (
                    <span className="rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-white/50">Hidden</span>
                  ) : null}
                </div>
              </div>
            </div>
            <p className="mt-3 text-xs leading-5 text-white/40">
              {row.availability_days} working days · {row.upcoming_bookings} upcoming
            </p>
            <p className="mt-0.5 truncate text-xs leading-5 text-white/40">
              {(row.languages ?? []).join(", ") || "No languages"} · {(row.specialties ?? []).join(", ") || "No specialties"}
            </p>
            <p className="mt-3 text-xs leading-5 text-white/45">
              Identity {row.identity_status ? `${row.identity_status}${row.age_verified ? ", 21+" : ""}` : "empty"} · Background {checkLabel(row.background_check_status)} · Interview {checkLabel(row.interview_status)} · Training {checkLabel(row.training_status)} · Agreement {row.agreement_signed ? "recorded" : "empty"} · Approval {row.admin_approved ? "recorded" : "empty"}
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="inline-flex h-11 flex-1 items-center justify-center rounded-full border border-white/15 text-[13px] font-semibold" onClick={() => setSelected(row.id)}>Edit profile</button>
              <button type="button" className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-[#FF2D78] text-[13px] font-semibold text-white" onClick={() => setSelected(row.id)}>Availability</button>
            </div>
            {selected === row.id ? (
              <RecordPanel
                key={recordPanelKey(row)}
                wingmanId={row.id}
                accountEmail={row.account_email}
                initial={recordFormFromRow({
                  identityStatus: row.identity_status,
                  ageVerified: row.age_verified,
                  background: row.background_check_status,
                  interview: row.interview_status,
                  training: row.training_status,
                  agreementSigned: row.agreement_signed,
                  adminApproved: row.admin_approved,
                  weekdays: row.availability_weekdays ?? [],
                  startMinute: row.availability_start,
                  endMinute: row.availability_end,
                })}
                onSaved={(text) => { setMessage(text); load(); }}
              />
            ) : null}
            <Link href="/operator/bookings?status=awaiting_wingman_assignment" className="mt-3 inline-flex h-11 items-center text-[13px] font-semibold text-[#FF2D78]">
              Assign on a booking
            </Link>
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-3">
              <button type="button" className="h-11 rounded-xl border border-white/15 text-[13px]" onClick={(event) => void act(event, row.id, "hide")}>Hide</button>
              <button type="button" className="h-11 rounded-xl border border-white/15 text-[13px]" onClick={(event) => void act(event, row.id, "suspend")}>Suspend</button>
              <button type="button" className="h-11 rounded-xl border border-white/15 text-[13px]" onClick={(event) => void act(event, row.id, "reactivate")}>Reactivate</button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

function ProfilePhotoForm({ wingmanId, onSaved }: { wingmanId: string; onSaved: (message: string) => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const uploadRef = useRef<XMLHttpRequest | null>(null);

  async function upload(file: File) {
    const name = file.name.toLowerCase();
    const type = file.type.toLowerCase();
    const heic = type.includes("heic") || type.includes("heif") || name.endsWith(".heic") || name.endsWith(".heif");
    const raster = type === "" || type === "image/jpeg" || type === "image/png" || type === "image/webp";
    if (!heic && !raster) {
      setError("Use a JPEG, PNG, WebP, or iPhone HEIC photo.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("This photo is too large. The limit is 20 MB.");
      return;
    }
    setError("");
    setPreview(URL.createObjectURL(file));
    setProgress(0);
    uploadRef.current?.abort();
    const body = new FormData();
    body.set("wingmanId", wingmanId);
    body.set("photo", file);
    body.set("uploadSeq", nextUploadSeq());
    try {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        uploadRef.current = xhr;
        xhr.open("POST", "/api/operator/wingmen");
        xhr.upload.onprogress = (event) => {
          if (uploadRef.current !== xhr || !event.lengthComputable) return;
          setProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
        };
        xhr.onabort = () => reject(new Error("aborted"));
        xhr.onerror = () => reject(new Error("The photo did not upload. Check your connection and try again."));
        xhr.onload = () => {
          let payload: { error?: string; superseded?: boolean } = {};
          try {
            payload = JSON.parse(xhr.responseText) as { error?: string };
          } catch {
            payload = {};
          }
          if (xhr.status >= 200 && xhr.status < 300 && !payload.error) {
            setProgress(100);
            resolve();
            return;
          }
          reject(new Error(payload.error || "The photo did not upload."));
        };
        xhr.send(body);
      });
      setProgress(null);
      onSaved("Saved. The profile photo is on the public profile.");
    } catch (reason) {
      if (reason instanceof Error && reason.message === "aborted") return;
      setError(reason instanceof Error ? reason.message : "The photo did not upload. Tap Retry.");
      setProgress(null);
    }
  }

  return (
    <div className="mt-3">
      {preview ? <img src={preview} alt="" className="mb-2 h-24 w-full rounded-xl object-cover" /> : null}
      <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-white/15 px-3 text-[12px] font-semibold">
        {progress != null ? `Uploading ${progress}%` : error ? "Retry photo" : "Change profile photo"}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void upload(file);
          }}
        />
      </label>
      {error ? <p className="mt-1 text-[12px] text-red-200">{error} The previous photo stays until a new one is saved.</p> : null}
    </div>
  );
}

function recordPanelKey(row: Wingman): string {
  return [
    row.id,
    row.identity_status,
    row.age_verified,
    row.background_check_status,
    row.interview_status,
    row.training_status,
    row.agreement_signed,
    row.admin_approved,
    row.availability_start,
    row.availability_end,
    (row.availability_weekdays ?? []).join(","),
  ].join("|");
}

function RecordPanel({
  wingmanId,
  accountEmail,
  initial,
  onSaved,
}: {
  wingmanId: string;
  accountEmail: string | null;
  initial: ReturnType<typeof recordFormFromRow>;
  onSaved: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const [identity, setIdentity] = useState(initial.identity);
  const [ageConfirmed, setAgeConfirmed] = useState(initial.ageConfirmed);
  const [background, setBackground] = useState(initial.background);
  const [interview, setInterview] = useState(initial.interview);
  const [training, setTraining] = useState(initial.training);
  const [agreement, setAgreement] = useState(initial.agreement);
  const [approval, setApproval] = useState(initial.approval);
  const [days, setDays] = useState<number[]>(initial.days);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);

  async function save(body: Record<string, unknown>) {
    const response = await fetch("/api/operator/wingmen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "record", wingmanId, ...body }),
    });
    const payload = (await response.json()) as { error?: string };
    onSaved(response.ok ? "Recorded. This did not make them bookable." : payload.error ?? "That did not save.");
  }

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-white/10 p-3 text-xs leading-5 text-white/55">
      <p>Saving checks for {accountEmail ?? "this profile"}. A saved check stays on this account after reload. It does not make them bookable.</p>
      <p>Identity: {HOST_COPY.identity}</p>
      <select value={identity} onChange={(event) => setIdentity(event.target.value)} className="h-10 w-full rounded-lg border border-white/15 bg-[#05070b] px-2">
        <option value="">Identity result</option>
        <option value="pending">Pending</option>
        <option value="verified">Verified</option>
        <option value="failed">Failed</option>
        <option value="requires_input">Needs another look</option>
      </select>
      <label className="flex items-center gap-2"><input type="checkbox" checked={ageConfirmed} onChange={(event) => setAgeConfirmed(event.target.checked)} /> ID showed 21 or older</label>
      <p>Background: {HOST_COPY.background}</p>
      <select value={background} onChange={(event) => setBackground(event.target.value)} className="h-10 w-full rounded-lg border border-white/15 bg-[#05070b] px-2">
        <option value="">Background result</option>
        <option value="not_started">Not started</option>
        <option value="exempt">Exempt, not passed</option>
        <option value="clear">Clear</option>
        <option value="review">Review</option>
        <option value="failed">Failed</option>
      </select>
      <p>Interview: {HOST_COPY.interview}</p>
      <select value={interview} onChange={(event) => setInterview(event.target.value)} className="h-10 w-full rounded-lg border border-white/15 bg-[#05070b] px-2">
        <option value="">Interview result</option>
        <option value="not_started">Not started</option>
        <option value="exempt">Exempt, not passed</option>
        <option value="passed">Passed</option>
        <option value="failed">Failed</option>
      </select>
      <p>Training: {HOST_COPY.training}</p>
      <select value={training} onChange={(event) => setTraining(event.target.value)} className="h-10 w-full rounded-lg border border-white/15 bg-[#05070b] px-2">
        <option value="">Training result</option>
        <option value="not_started">Not started</option>
        <option value="exempt">Exempt, not passed</option>
        <option value="passed">Passed</option>
        <option value="failed">Failed</option>
      </select>
      <p>Agreement: {HOST_COPY.agreement}</p>
      <select value={agreement} onChange={(event) => setAgreement(event.target.value)} className="h-10 w-full rounded-lg border border-white/15 bg-[#05070b] px-2">
        <option value="">Agreement</option>
        <option value="no">Not signed</option>
        <option value="yes">Signed</option>
      </select>
      <p>Approval: {HOST_COPY.approval}</p>
      <select value={approval} onChange={(event) => setApproval(event.target.value)} className="h-10 w-full rounded-lg border border-white/15 bg-[#05070b] px-2">
        <option value="">Admin approval</option>
        <option value="no">Not approved</option>
        <option value="yes">Approved</option>
      </select>
      <textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Evidence reference for the check you are saving" className="min-h-20 w-full rounded-lg border border-white/15 bg-transparent px-2 py-2" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="h-9 rounded-lg border border-white/15 px-3" onClick={() => void save({ check: "identity", result: identity, reference: note, ageConfirmed })}>Save identity</button>
        <button type="button" className="h-9 rounded-lg border border-white/15 px-3" onClick={() => void save({ check: "background", result: background, reference: note })}>Save background</button>
        <button type="button" className="h-9 rounded-lg border border-white/15 px-3" onClick={() => void save({ check: "interview", result: interview, reference: note })}>Save interview</button>
        <button type="button" className="h-9 rounded-lg border border-white/15 px-3" onClick={() => void save({ check: "training", result: training, reference: note })}>Save training</button>
        <button type="button" className="h-9 rounded-lg border border-white/15 px-3" onClick={() => agreement ? void save({ check: "agreement", accepted: agreement === "yes", reference: note }) : onSaved("Choose whether the agreement is signed.")}>Save agreement</button>
        <button type="button" className="h-9 rounded-lg border border-white/15 px-3" onClick={() => approval ? void save({ check: "approval", accepted: approval === "yes", reference: note }) : onSaved("Choose whether this person is approved.")}>Save approval</button>
      </div>
      <p>Availability: {HOST_COPY.availability}</p>
      <div className="flex flex-wrap gap-2">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label, index) => (
          <label key={label} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={days.includes(index)}
              onChange={(event) => setDays(event.target.checked ? [...days, index] : days.filter((day) => day !== index))}
            />
            {label}
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input type="time" value={start} onChange={(event) => setStart(event.target.value)} className="h-10 rounded-lg border border-white/15 bg-transparent px-2" />
        <input type="time" value={end} onChange={(event) => setEnd(event.target.value)} className="h-10 rounded-lg border border-white/15 bg-transparent px-2" />
      </div>
      <button
        type="button"
        className="h-9 rounded-lg border border-white/15 px-3"
        onClick={() => {
          const startMinute = minutes(start);
          let endMinute = minutes(end);
          if (startMinute === 0 && end === "23:59") endMinute = 1440;
          void save({ check: "availability", weekdays: days, startMinute, endMinute });
        }}
      >
        Save availability
      </button>
      <button
        type="button"
        className="h-9 rounded-lg bg-[#FFFFFF] px-3 font-semibold text-[#070B14]"
        onClick={() => {
          void (async () => {
            const response = await fetch("/api/operator/wingmen", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "enable_booking", wingmanId }),
            });
            const payload = (await response.json()) as { error?: string };
            onSaved(response.ok ? "Verified and bookable, because every check was already recorded." : payload.error ?? "Not enabled.");
          })();
        }}
      >
        Mark verified and bookable
      </button>
    </div>
  );
}

function minutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return Number.NaN;
  return hour * 60 + minute;
}

const HOST_COPY = {
  identity: "Who checked a government photo ID, the date, and that the person is 21 or older. Do not upload the ID.",
  background: "Vendor and case reference. Clear is only saved with that reference.",
  interview: "Interviewer name and date. Passed is only saved with both.",
  training: "What was completed, the date, and who recorded it.",
  agreement: "Agreement version or the date it was signed.",
  approval: "A written reason. This does not replace the other checks.",
  availability: "Real weekdays and a same-day start and end. Do not invent a night.",
};
