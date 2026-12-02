/** 46000 → "₹46,000"; up to two decimals, Indian digit grouping. */
export const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** A date as YYYY-MM-DD (its UTC calendar day); null stays null. */
export const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
