export const HOST_EVIDENCE = {
  identity:
    "Who checked a government photo ID in person, the date, and that the person is 21 or older. Do not upload the ID or a document number.",
  background:
    "The background-check vendor and case reference, plus the written result. Clear is only recorded with that reference.",
  interview: "The interviewer name, the date, and the result. Passed is only recorded with both.",
  training: "The training that was completed, the date, and who recorded it.",
  agreement: "The agreement version or the date it was signed. Leave this unsigned until you have that.",
  approval: "A written reason. Approval does not replace identity, background, interview, training, or the agreement.",
  availability: "The weekdays and the start and end time this person can actually work. Do not enter a night they are not free.",
} as const;

const MIN_REFERENCE = 8;

export type IdentityResult = "pending" | "processing" | "verified" | "failed" | "requires_input";
export type BackgroundResult = "not_started" | "clear" | "failed" | "review" | "exempt";
export type PassResult = "not_started" | "passed" | "failed" | "exempt";

export function gateSatisfied(kind: "background" | "interview" | "training", status: string | null): boolean {
  if (kind === "background") return status === "clear" || status === "exempt";
  return status === "passed" || status === "exempt";
}

function reference(value: unknown): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 240);
}

function longEnough(value: string): boolean {
  return value.length >= MIN_REFERENCE;
}

export function parseIdentityRecord(body: { result?: string; reference?: string; ageConfirmed?: boolean }):
  | { ok: true; result: IdentityResult; reference: string; ageVerified: boolean }
  | { ok: false; error: string } {
  const result = String(body.result ?? "") as IdentityResult;
  if (!["pending", "processing", "verified", "failed", "requires_input"].includes(result)) {
    return { ok: false, error: "Choose an identity result. Nothing is pre-checked." };
  }
  const note = reference(body.reference);
  if (result === "verified") {
    if (!longEnough(note)) return { ok: false, error: HOST_EVIDENCE.identity };
    if (body.ageConfirmed !== true) return { ok: false, error: "Confirm the ID showed the person is 21 or older." };
    return { ok: true, result, reference: note, ageVerified: true };
  }
  if (result !== "pending" && !longEnough(note)) return { ok: false, error: HOST_EVIDENCE.identity };
  return { ok: true, result, reference: note, ageVerified: false };
}

export function parseBackgroundRecord(body: { result?: string; reference?: string }):
  | { ok: true; result: BackgroundResult; reference: string }
  | { ok: false; error: string } {
  const result = String(body.result ?? "") as BackgroundResult;
  if (result === "exempt") {
    return { ok: false, error: "Exempt is not a passed background check. It is recorded only by the owner-operated exemption." };
  }
  if (!["not_started", "clear", "failed", "review"].includes(result)) {
    return { ok: false, error: "Choose a background result. Nothing is pre-checked." };
  }
  const note = reference(body.reference);
  if (result !== "not_started" && !longEnough(note)) return { ok: false, error: HOST_EVIDENCE.background };
  return { ok: true, result, reference: note };
}

export function parsePassRecord(
  kind: "interview" | "training",
  body: { result?: string; reference?: string },
): { ok: true; result: PassResult; reference: string } | { ok: false; error: string } {
  const result = String(body.result ?? "") as PassResult;
  if (result === "exempt") {
    return { ok: false, error: `Exempt is not a passed ${kind}. It is recorded only by the owner-operated exemption.` };
  }
  if (!["not_started", "passed", "failed"].includes(result)) {
    return { ok: false, error: `Choose a ${kind} result. Nothing is pre-checked.` };
  }
  const note = reference(body.reference);
  if (result !== "not_started" && !longEnough(note)) return { ok: false, error: HOST_EVIDENCE[kind] };
  return { ok: true, result, reference: note };
}

export function parseFlagRecord(
  kind: "agreement" | "approval",
  body: { accepted?: boolean; reference?: string },
): { ok: true; accepted: boolean; reference: string } | { ok: false; error: string } {
  if (typeof body.accepted !== "boolean") {
    return { ok: false, error: "Choose yes or no. Nothing is pre-checked." };
  }
  const note = reference(body.reference);
  if (body.accepted && !longEnough(note)) return { ok: false, error: HOST_EVIDENCE[kind] };
  return { ok: true, accepted: body.accepted, reference: note };
}

export function parseAvailabilityRecord(body: { weekdays?: number[]; startMinute?: number; endMinute?: number }):
  | { ok: true; weekdays: number[]; startMinute: number; endMinute: number }
  | { ok: false; error: string } {
  const weekdays = [...new Set((body.weekdays ?? []).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort(
    (a, b) => a - b,
  );
  const startMinute = Number(body.startMinute);
  const endMinute = Number(body.endMinute);
  if (
    weekdays.length === 0 ||
    !Number.isInteger(startMinute) ||
    !Number.isInteger(endMinute) ||
    startMinute < 0 ||
    startMinute >= 1440 ||
    endMinute <= startMinute ||
    endMinute > 1440
  ) {
    return { ok: false, error: HOST_EVIDENCE.availability };
  }
  return { ok: true, weekdays, startMinute, endMinute };
}

export type StoredHostRecord = {
  identityStatus: string | null;
  ageVerified: boolean;
  background: string | null;
  interview: string | null;
  training: string | null;
  agreementSigned: boolean | null;
  adminApproved: boolean | null;
  weekdays: number[];
  startMinute: number | null;
  endMinute: number | null;
};

export type RecordFormState = {
  identity: string;
  ageConfirmed: boolean;
  background: string;
  interview: string;
  training: string;
  agreement: string;
  approval: string;
  days: number[];
  start: string;
  end: string;
};

export function minuteToClock(minute: number | null): string {
  if (minute == null || !Number.isInteger(minute)) return "";
  const shown = minute >= 1440 ? 23 * 60 + 59 : Math.min(23 * 60 + 59, Math.max(0, minute));
  return `${String(Math.floor(shown / 60)).padStart(2, "0")}:${String(shown % 60).padStart(2, "0")}`;
}

/** Map a stored row back onto the form. A missing row stays blank. It does not invent a pass. */
export function recordFormFromRow(row: StoredHostRecord): RecordFormState {
  return {
    identity: row.identityStatus ?? "",
    ageConfirmed: row.ageVerified === true,
    background: row.background ?? "",
    interview: row.interview ?? "",
    training: row.training ?? "",
    agreement: row.agreementSigned === true ? "yes" : "",
    approval: row.adminApproved === true ? "yes" : "",
    days: [...new Set(row.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b),
    start: minuteToClock(row.startMinute),
    end: minuteToClock(row.endMinute),
  };
}

export function missingBookableGates(row: {
  identityVerified: boolean;
  background: string | null;
  interview: string | null;
  training: string | null;
  agreement: boolean;
  approval: boolean;
  availabilityDays: number;
}): string[] {
  const missing: string[] = [];
  if (!row.identityVerified) missing.push("identity");
  if (!gateSatisfied("background", row.background)) missing.push("background");
  if (!gateSatisfied("interview", row.interview)) missing.push("interview");
  if (!gateSatisfied("training", row.training)) missing.push("training");
  if (!row.agreement) missing.push("agreement");
  if (!row.approval) missing.push("approval");
  if (row.availabilityDays < 1) missing.push("availability");
  return missing;
}
