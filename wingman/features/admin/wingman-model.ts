export type Wingman = {
  id: string;
  user_id?: string | null;
  display_name: string;
  photo_url?: string | null;
  account_email: string | null;
  account_phone?: string | null;
  account_first_name?: string | null;
  account_last_name?: string | null;
  biography?: string | null;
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
  availability_days: number;
  availability_weekdays: number[] | null;
  availability_start: number | null;
  availability_end: number | null;
  upcoming_bookings: number;
  updated_at?: string | null;
};

export type WingmanFilter = "all" | "available" | "pending";

/** Approval is pending until an admin records approval. Availability is a separate schedule. */
export function pendingApproval(row: Wingman): boolean {
  return row.verification_status === "pending" || row.admin_approved !== true;
}

export function matchesWingman(row: Wingman, filter: WingmanFilter): boolean {
  if (filter === "available") return row.screening_bookable && !row.suspended_at && !row.public_hidden;
  if (filter === "pending") return pendingApproval(row) && !row.suspended_at;
  return true;
}

export function wingmanStatus(row: Wingman): { label: string; tone: "green" | "amber" | "red" | "pink" } {
  if (row.suspended_at) return { label: "Suspended", tone: "pink" };
  if (pendingApproval(row)) return { label: "Pending review", tone: "pink" };
  if (row.screening_bookable && !row.public_hidden) return { label: "Available", tone: "green" };
  return { label: "Not available", tone: "amber" };
}

export function availabilityLine(row: Wingman): string {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const days = (row.availability_weekdays ?? []).map((day) => names[day]).filter(Boolean);
  if (days.length === 0) return "No days on file";
  return days.join(", ");
}
