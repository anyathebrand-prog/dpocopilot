// Client size band, from its number of departments or units only (data subjects don't affect size or fee).
export const SIZES: [string, string][] = [
  ["small", "Small (1 to 5 departments)"],
  ["medium", "Medium (6 to 10 departments)"],
  ["large", "Large (11 to 15 departments)"],
  ["xlarge", "Extra Large (16 departments and above)"],
];
/** Extra Large has no set fee: the DPCO asks for a quote and the Secretary sets the amount for that client. */
export const QUOTE_SIZE = "xlarge";
/** The sizes with a set fee (Secretary → Platform settings). */
export const PRICED_SIZES = SIZES.filter(([k]) => k !== QUOTE_SIZE);
export const sizeLabel = (k?: string | null) => SIZES.find(([v]) => v === k)?.[1] ?? k ?? "";

export const sizeFor = (departments: number) => (departments <= 5 ? "small" : departments <= 10 ? "medium" : departments <= 15 ? "large" : "xlarge");
