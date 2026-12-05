import { publicOriginFromEnv } from "@/lib/email/origin";

export function customerConfirmationText(input: {
  reference: string;
  experience: string;
  whenMiami: string;
  guestCount: number;
  amountPaid: string;
  link: string;
}): string {
  const people = input.guestCount === 1 ? "1 person" : `${input.guestCount} people`;
  return [
    `Wingman booking ${input.reference}`,
    input.experience,
    `${input.whenMiami} Miami`,
    people,
    `Paid ${input.amountPaid}`,
    input.link,
  ].join("\n");
}

export function wingmanNoticeText(input: {
  reference: string;
  experience: string;
  whenMiami: string;
  guestCount: number;
  link: string;
}): string {
  const people = input.guestCount === 1 ? "1 person" : `${input.guestCount} people`;
  return [`Confirmed booking ${input.reference}`, input.experience, `${input.whenMiami} Miami`, people, input.link].join("\n");
}

export function confirmationAllowed(status: string): boolean {
  return status === "confirmed";
}

export function bookingLink(orderId: string | null, requestId: string): string {
  const origin = publicOriginFromEnv();
  if (orderId) return `${origin}/booking/confirmed?order=${encodeURIComponent(orderId)}`;
  return `${origin}/booking/confirmed?request=${encodeURIComponent(requestId)}`;
}
