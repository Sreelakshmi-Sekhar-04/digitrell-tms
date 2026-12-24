/**
 * Speech recognition often writes a weight unit as a word that sounds like it ("hundred terms of steel") and spells the
 * number. Only a word right after a number, where a unit belongs, is corrected; every other word stays as it was heard.
 */
const ONES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const WORD = `(?:${[...Object.keys(ONES), 'hundred', 'thousand'].join('|')})`;
const NUMBER = `(\\d[\\d,]*(?:\\.\\d+)?|(?:a\\s+)?${WORD}(?:(?:\\s+and)?[\\s-]+${WORD})*)`;
const TONNES = 'tonnes?|tons?|tonns?|terms?|tunes?|turns?|tongues?|towns?|tens|tans';
const KILOS = 'kgs?|kilos?|kilograms?';
/** "turns" and "towns" are units only before "of ..." or at the end of a phrase, not in "2 towns away" or "30 terms and conditions". */
const END = '(?=\\s*(?:$|[,.;!?]|of\\b|on\\b|for\\b|from\\b|to\\b|tomorrow\\b|today\\b|at\\b|with\\b|load\\b))';
const TONNES_AFTER = new RegExp(`\\b${NUMBER}\\s+(?:${TONNES})\\b${END}`, 'gi');
const KILOS_AFTER = new RegExp(`\\b${NUMBER}\\s+(?:${KILOS})(?![a-z])${END}`, 'gi');

/** "hundred" to "100", "one hundred and twenty" to "120"; digits stay as they are. */
function digits(said: string): string {
  if (/^\d/.test(said)) return said;
  let total = 0;
  let part = 0;
  for (const w of said.toLowerCase().split(/[\s-]+/)) {
    if (w === 'hundred') part = (part || 1) * 100;
    else if (w === 'thousand') {
      total += (part || 1) * 1000;
      part = 0;
    } else part += ONES[w] ?? 0;
  }
  return String(total + part);
}

export const fixSpokenUnits = (text: string): string =>
  text
    .replace(TONNES_AFTER, (_m, n: string) => `${digits(n)} tonnes`)
    .replace(KILOS_AFTER, (_m, n: string) => `${digits(n)} kg`);
