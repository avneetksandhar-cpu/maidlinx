/** Client-safe unpaid booking gate. Webhook marks paid — never the success URL. */
export function bookingNeedsPayment(input: {
  status?: string | null;
  paymentStatus?: string | null;
}): boolean {
  const status = String(input.status ?? "");
  const payment = String(input.paymentStatus ?? "");
  if (payment === "paid" || payment === "refunded") return false;
  if (
    [
      "paid",
      "confirmed",
      "in_progress",
      "completed",
      "cancelled",
      "refunded",
      "disputed",
      "awaiting_wingman_assignment",
      "wingman_assigned",
    ].includes(status)
  ) {
    return false;
  }
  return (
    status === "payment_pending" ||
    status === "accepted" ||
    status === "draft" ||
    payment === "checkout_created" ||
    payment === "failed"
  );
}
