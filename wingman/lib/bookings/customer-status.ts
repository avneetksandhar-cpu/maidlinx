export type CustomerReservationState =
  | "REQUESTED"
  | "AWAITING_ASSIGNMENT"
  | "CONFIRMED"
  | "WINGMAN_ASSIGNED"
  | "CANCELLED"
  | "COMPLETED";

export function customerReservationState(input: {
  status?: string | null;
  wingmanName?: string | null;
  cancelled?: boolean;
  past?: boolean;
}): CustomerReservationState {
  const status = String(input.status ?? "").toLowerCase();
  if (input.cancelled || status === "cancelled" || status === "canceled" || status === "cancelled_wingman") {
    return "CANCELLED";
  }
  if (input.past) return "COMPLETED";
  if (input.wingmanName?.trim() || status === "wingman_assigned") return "WINGMAN_ASSIGNED";
  if (status === "awaiting_wingman_assignment" || status === "paid") return "AWAITING_ASSIGNMENT";
  if (status === "confirmed" || status === "in_progress") return "CONFIRMED";
  return "REQUESTED";
}

export function customerReservationLabel(state: CustomerReservationState): string {
  switch (state) {
    case "REQUESTED":
      return "REQUESTED";
    case "AWAITING_ASSIGNMENT":
      return "AWAITING ASSIGNMENT";
    case "CONFIRMED":
      return "CONFIRMED";
    case "WINGMAN_ASSIGNED":
      return "WINGMAN ASSIGNED";
    case "CANCELLED":
      return "CANCELLED";
    case "COMPLETED":
      return "COMPLETED";
  }
}
