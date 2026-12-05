/** The sole owner-operated Wingman. Matched by profile id and account email together. */
export const OWNER_OPERATED_WINGMAN_ID = "cd20ddb9-69bc-4e68-a7c8-53c250337acd";
export const OWNER_OPERATED_ACCOUNT_EMAIL = "andersondjeemo@gmail.com";

export function ownerExemptionAllowed(wingmanId: string, email: string): boolean {
  return wingmanId === OWNER_OPERATED_WINGMAN_ID && email.trim().toLowerCase() === OWNER_OPERATED_ACCOUNT_EMAIL;
}

export function ownerOperatedBookable(row: {
  bookable: boolean;
  ownerOperated?: boolean;
  wingmanId?: string;
}): boolean {
  return row.bookable === true && row.ownerOperated === true && row.wingmanId === OWNER_OPERATED_WINGMAN_ID;
}
