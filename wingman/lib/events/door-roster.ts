export type DoorRosterFilter = "expected" | "arrived" | "all";

type RosterBooking = {
  guestName?: string;
  cancelled: boolean;
  statusLabel: string;
  arrivedAt: string | null;
  passCode?: string | null;
};

export function doorGuestStatus(booking: Pick<RosterBooking, "cancelled" | "statusLabel" | "arrivedAt">): string {
  if (booking.statusLabel === "Refunded") return "Refunded";
  if (booking.cancelled) return "Cancelled";
  if (booking.arrivedAt) return "Arrived";
  return "Expected";
}

export function filterDoorRoster<T extends RosterBooking>(bookings: T[], filter: DoorRosterFilter, query: string): T[] {
  const needle = query.trim().toLowerCase();
  return bookings.filter((booking) => {
    if (filter === "expected" && (booking.cancelled || booking.arrivedAt)) return false;
    if (filter === "arrived" && (booking.cancelled || !booking.arrivedAt)) return false;
    if (!needle) return true;
    const name = (booking.guestName || "guest").toLowerCase();
    const code = (booking.passCode || "").toLowerCase();
    return name.includes(needle) || (code !== "" && code.includes(needle));
  });
}

/**
 * Seats one door booking occupies.
 * Nightclub and yacht take 1. Dinner uses the saved party size, capped at 2.
 * Other categories keep the saved party size. Cancelled rows are excluded by the caller.
 */
export function doorOccupiedSeats(category: string | null | undefined, storedGuests: number): number {
  const key = String(category ?? "").trim().toLowerCase();
  const guests = Number(storedGuests);
  const saved = Number.isInteger(guests) && guests > 0 ? guests : 0;
  if (key === "nightclub" || key === "nightlife" || key === "yacht") return 1;
  if (key === "dinner") return Math.min(saved, 2);
  return saved;
}

export function doorRosterSummary(guestTotal: number, arrivedGuests: number): string {
  const total = Number.isFinite(guestTotal) ? Math.max(0, Math.floor(guestTotal)) : 0;
  const arrived = Number.isFinite(arrivedGuests) ? Math.max(0, Math.floor(arrivedGuests)) : 0;
  const remaining = Math.max(0, total - arrived);
  const noun = total === 1 ? "guest" : "guests";
  return `${total} ${noun} total · ${arrived} arrived · ${remaining} remaining`;
}
