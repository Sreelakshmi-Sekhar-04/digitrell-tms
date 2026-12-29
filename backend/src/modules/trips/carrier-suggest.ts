import { SUGGEST_MUCH_CHEAPER_PCT } from './carrier-history.constants';

/*
 * Which carrier to suggest, from this shipper's own record only (no stored score):
 *   1. the cheapest carrier with no warnings;
 *   2. unless a carrier with warnings is at least SUGGEST_MUCH_CHEAPER_PCT percent cheaper than it;
 *   3. if every carrier has warnings, the cheapest one (the reason says so).
 * Ties on rate go to the better on-time rate, then the name. The reason only states what is true.
 */

export interface SuggestInput {
  id: string;
  name: string;
  rate: number;
  /** This shipper's on-time rate with the carrier; null = no deliveries yet. */
  onTimePct: number | null;
  warnings: number;
}

const byCheapest = (a: SuggestInput, b: SuggestInput) =>
  a.rate - b.rate || (b.onTimePct ?? -1) - (a.onTimePct ?? -1) || a.name.localeCompare(b.name);

export function pickSuggested(items: SuggestInput[]): { id: string; reason: string } | null {
  if (!items.length) return null;
  const sorted = [...items].sort(byCheapest);
  const cheapest = sorted[0]!;
  const clean = sorted.find((c) => c.warnings === 0);
  if (items.length === 1) return { id: cheapest.id, reason: cheapest.warnings ? 'Only carrier on this lane' : 'Only carrier on this lane, no issues on record' };
  if (!clean)
    return { id: cheapest.id, reason: 'Cheapest, but every carrier here has warnings: check them before booking' };
  if (cheapest.warnings && cheapest.rate <= clean.rate * (1 - SUGGEST_MUCH_CHEAPER_PCT / 100)) {
    const pct = Math.round((100 * (clean.rate - cheapest.rate)) / clean.rate);
    return { id: cheapest.id, reason: `Much cheaper (${pct}% below ${clean.name}), but it has warnings` };
  }
  return { id: clean.id, reason: 'Cheapest with no issues on record' };
}
