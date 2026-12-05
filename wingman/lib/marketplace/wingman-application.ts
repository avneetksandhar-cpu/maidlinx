import { getSql } from "@/lib/neon";

export const MIN_ACCOUNT_AGE = 21;

export const APPLICANT_STATUSES = [
  "application_started",
  "application_submitted",
  "verification_pending",
  "under_review",
  "approved",
  "rejected",
  "suspended",
] as const;

export type ApplicantStatus = (typeof APPLICANT_STATUSES)[number];

const APPLICANT_WRITABLE = new Set<ApplicantStatus>(["application_started", "application_submitted"]);

export const ADMIN_DECISIONS = [
  "under_review",
  "more_information_required",
  "approved",
  "rejected",
  "suspended",
  "verification_pending",
] as const;

export const PRIVATE_DOCUMENT_KINDS = ["profile_photo", "lifestyle", "selfie"] as const;
export type PrivateDocumentKind = (typeof PRIVATE_DOCUMENT_KINDS)[number];

export function adminCanSetStatus(status: string): boolean {
  return (ADMIN_DECISIONS as readonly string[]).includes(status);
}

export function privateDocumentKind(value: string): PrivateDocumentKind | null {
  return (PRIVATE_DOCUMENT_KINDS as readonly string[]).includes(value) ? (value as PrivateDocumentKind) : null;
}

export function ageFromDob(dob: string, now = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [year, month, day] = dob.split("-").map(Number);
  let age = now.getUTCFullYear() - year;
  const monthDelta = now.getUTCMonth() + 1 - month;
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < day)) age -= 1;
  return age;
}

export function assertAdult(dob: string, minimum = MIN_ACCOUNT_AGE): string | null {
  const age = ageFromDob(dob);
  if (age == null) return "Enter a real date of birth.";
  if (age < minimum) return `You must be ${minimum} or older.`;
  return null;
}

export function applicantCanSetStatus(status: string): status is ApplicantStatus {
  return APPLICANT_WRITABLE.has(status as ApplicantStatus);
}

export async function saveApplicationDraft(input: {
  userId: string;
  step: number;
  answers: Record<string, unknown>;
  submit: boolean;
  consent: boolean;
}) {
  const status: ApplicantStatus = input.submit ? "application_submitted" : "application_started";
  if (!applicantCanSetStatus(status)) throw new Error("That status cannot be set here.");
  const background = input.consent ? "consent_received" : "not_started";
  const rows = (await getSql()`
    INSERT INTO wingman_application_drafts (user_id, status, step, answers, background_check_status, submitted_at)
    VALUES (
      ${input.userId}::uuid,
      ${status},
      ${input.step},
      ${JSON.stringify(input.answers)}::jsonb,
      ${background},
      CASE WHEN ${input.submit} THEN now() ELSE NULL END
    )
    ON CONFLICT (user_id) DO UPDATE SET
      status = CASE
        WHEN wingman_application_drafts.status IN ('approved', 'rejected', 'suspended', 'under_review', 'verification_pending')
          THEN wingman_application_drafts.status
        ELSE EXCLUDED.status
      END,
      step = EXCLUDED.step,
      answers = wingman_application_drafts.answers || EXCLUDED.answers,
      background_check_status = CASE
        WHEN wingman_application_drafts.background_check_status IN ('cleared', 'processing', 'review_required', 'failed')
          THEN wingman_application_drafts.background_check_status
        ELSE EXCLUDED.background_check_status
      END,
      submitted_at = COALESCE(wingman_application_drafts.submitted_at, EXCLUDED.submitted_at),
      updated_at = now()
    RETURNING status, step
  `) as Array<{ status: string; step: number }>;
  return { status: rows[0]?.status ?? status, verified: false as const, bookable: false as const };
}

export function applicationSubmitError(answers: Record<string, unknown>): string | null {
  const text = (key: string) => String(answers[key] ?? "").trim();
  if (text("legalFirst").length < 2 || text("legalLast").length < 2) return "Enter your legal name.";
  if (text("phone").replace(/\D/g, "").length < 10) return "Enter a phone number.";
  const ageError = assertAdult(text("dob"));
  if (ageError) return ageError;
  if (text("city").length < 2 || text("market").length < 2) return "Enter your city and market.";
  if (text("bio").length < 20) return "Write a short bio.";
  if (text("languages").length < 2) return "Add the languages you speak.";
  if (text("emergencyName").length < 2 || text("emergencyPhone").replace(/\D/g, "").length < 10) {
    return "Add an emergency contact.";
  }
  if (answers.conduct !== true && answers.conduct !== "yes") return "Agree to the code of conduct.";
  if (answers.safety !== true && answers.safety !== "yes") return "Acknowledge the safety rules.";
  return null;
}

export async function ensurePendingWingman(userId: string, displayName: string, legalName: string) {
  const name = displayName.trim().slice(0, 80) || "Applicant";
  await getSql()`
    INSERT INTO wingmen (user_id, display_name, legal_name, areas, verification_status)
    VALUES (${userId}::uuid, ${name}, ${legalName.trim().slice(0, 120)}, ARRAY['Miami']::text[], 'pending')
    ON CONFLICT (user_id) DO NOTHING
  `;
}
