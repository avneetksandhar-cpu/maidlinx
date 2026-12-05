export const HOUSE_BOTTLE_DISCLAIMER =
  "Liquor type is a preference note for your Wingman. It is not a reserved bottle, brand, or included pour.";

export function mentionsLiquorType(text: string | null | undefined): boolean {
  return /tequila|vodka|cognac|whiskey|whisky|champagne|liquor|bottle/i.test(String(text ?? ""));
}
