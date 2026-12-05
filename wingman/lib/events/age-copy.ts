/** Every Wingman booking is 21+ only. Never surface a source listing's 18+ or all-ages admission. */
export function reservationAgeCopy(_sourceAge = "", _title = ""): { admission: string | null; wingman: string } {
  return {
    admission: null,
    wingman: "21+ only. Valid government-issued ID required upon arrival",
  };
}

export const HOSTED_AGE_LINE = "21+ only. Valid government-issued ID required upon arrival";

/**
 * Dinner shows a venue attendance policy only when that venue's content is verified and the policy is stored.
 * Hosted yacht and nightclub keep the existing 21+ line. An unverified dinner does not invent one.
 */
export function detailAgeLine(input: {
  slug?: string | null;
  venueContentStatus?: string | null;
  venueAge?: string | null;
}): string | null {
  if (input.slug === "yacht" || input.slug === "nightclub") return HOSTED_AGE_LINE;
  if (input.slug !== "dinner") return null;
  if (String(input.venueContentStatus ?? "") !== "VERIFIED") return null;
  const stored = String(input.venueAge ?? "").trim();
  return stored || null;
}
