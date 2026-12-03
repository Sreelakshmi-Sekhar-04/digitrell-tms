/** "new delhi" → "New Delhi". */
export const cityCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
