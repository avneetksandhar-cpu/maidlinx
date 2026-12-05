"use client";

import { recordFormFromRow } from "@/lib/operator/host-record";
import { useState } from "react";

type Initial = ReturnType<typeof recordFormFromRow>;

export function WingmanChecks({
  wingmanId,
  initial,
  show,
  onSaved,
}: {
  wingmanId: string;
  initial: Initial;
  show: "availability" | "approval";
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
  const field = "mt-2 h-11 w-full rounded-xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-[14px] text-white";

  async function save(body: Record<string, unknown>) {
    const response = await fetch("/api/operator/wingmen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "record", wingmanId, ...body }),
    });
    const payload = (await response.json()) as { error?: string };
    onSaved(response.ok ? "Recorded. This did not make them bookable." : payload.error ?? "That did not save.");
  }

  if (show === "availability") {
    return (
      <div>
        <p>Weekdays and a same-day start and end. This does not approve the profile.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label, index) => (
            <label key={label} className="flex items-center gap-1 text-[13px]">
              <input type="checkbox" checked={days.includes(index)} onChange={(event) => setDays(event.target.checked ? [...days, index] : days.filter((day) => day !== index))} />
              {label}
            </label>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input type="time" value={start} onChange={(event) => setStart(event.target.value)} className={field} />
          <input type="time" value={end} onChange={(event) => setEnd(event.target.value)} className={field} />
        </div>
        <button
          type="button"
          className="mt-2 h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold text-white"
          onClick={() => {
            const [sh, sm] = start.split(":").map(Number);
            const [eh, em] = end.split(":").map(Number);
            const startMinute = sh * 60 + sm;
            let endMinute = eh * 60 + em;
            if (startMinute === 0 && end === "23:59") endMinute = 1440;
            void save({ check: "availability", weekdays: days, startMinute, endMinute });
          }}
        >
          Save availability
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p>Approval is separate from the name, photo, and bio. A saved check does not make this person bookable.</p>
      <select value={approval} onChange={(event) => setApproval(event.target.value)} className={field} aria-label="Admin approval">
        <option value="">Admin approval</option>
        <option value="no">Not approved</option>
        <option value="yes">Approved</option>
      </select>
      <select value={identity} onChange={(event) => setIdentity(event.target.value)} className={field} aria-label="Identity result">
        <option value="">Identity result</option>
        <option value="pending">Pending</option>
        <option value="verified">Verified</option>
        <option value="failed">Failed</option>
        <option value="requires_input">Needs another look</option>
      </select>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={ageConfirmed} onChange={(event) => setAgeConfirmed(event.target.checked)} /> ID showed 21 or older</label>
      <select value={background} onChange={(event) => setBackground(event.target.value)} className={field} aria-label="Background result">
        <option value="">Background result</option>
        <option value="not_started">Not started</option>
        <option value="exempt">Exempt, not passed</option>
        <option value="clear">Clear</option>
        <option value="review">Review</option>
        <option value="failed">Failed</option>
      </select>
      <select value={interview} onChange={(event) => setInterview(event.target.value)} className={field} aria-label="Interview result">
        <option value="">Interview result</option>
        <option value="not_started">Not started</option>
        <option value="exempt">Exempt, not passed</option>
        <option value="passed">Passed</option>
        <option value="failed">Failed</option>
      </select>
      <select value={training} onChange={(event) => setTraining(event.target.value)} className={field} aria-label="Training result">
        <option value="">Training result</option>
        <option value="not_started">Not started</option>
        <option value="exempt">Exempt, not passed</option>
        <option value="passed">Passed</option>
        <option value="failed">Failed</option>
      </select>
      <select value={agreement} onChange={(event) => setAgreement(event.target.value)} className={field} aria-label="Agreement">
        <option value="">Agreement</option>
        <option value="no">Not signed</option>
        <option value="yes">Signed</option>
      </select>
      <textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Evidence reference" className="min-h-20 w-full rounded-xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 py-2 text-[14px] text-white placeholder:text-[#9EC4E4]" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold text-white" onClick={() => {
          if (!approval) { onSaved("Choose whether this person is approved."); return; }
          if (!window.confirm("Save this approval? Availability, the name, and the photo stay as they are.")) return;
          void save({ check: "approval", accepted: approval === "yes", reference: note });
        }}>Save approval</button>
        <button type="button" className="h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold text-white" onClick={() => void save({ check: "identity", result: identity, reference: note, ageConfirmed })}>Save identity</button>
        <button type="button" className="h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold text-white" onClick={() => void save({ check: "background", result: background, reference: note })}>Save background</button>
        <button type="button" className="h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold text-white" onClick={() => void save({ check: "interview", result: interview, reference: note })}>Save interview</button>
        <button type="button" className="h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold text-white" onClick={() => void save({ check: "training", result: training, reference: note })}>Save training</button>
        <button type="button" className="h-11 rounded-xl border border-[#7EC8FF]/40 px-3 text-[13px] font-semibold text-white" onClick={() => agreement ? void save({ check: "agreement", accepted: agreement === "yes", reference: note }) : onSaved("Choose whether the agreement is signed.")}>Save agreement</button>
      </div>
    </div>
  );
}
