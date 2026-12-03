export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);

/** Rounds half away from zero (-7.5 to -8, 7.5 to 8), unlike Math.round which rounds -7.5 to -7. */
export const roundHalfAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

export const avg = (xs: number[]) =>
  xs.length ? roundHalfAway((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;
