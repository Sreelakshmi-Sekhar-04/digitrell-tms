import { DAY_MS, IST_OFFSET_MS } from '../../constants/time.constants';
import { periodOf } from './insight.service';

/** Periods the AI insights page can show; `month` = this month so far. */
export const INTELLIGENCE_PERIODS = ['month', 'last-month', '90d'] as const;
export type IntelligencePeriod = (typeof INTELLIGENCE_PERIODS)[number];
export const isIntelligencePeriod = (x: unknown): x is IntelligencePeriod =>
  INTELLIGENCE_PERIODS.includes(x as IntelligencePeriod);

export type Granularity = 'week' | 'month';
export const granularityOf = (x: unknown): Granularity => (x === 'month' ? 'month' : 'week');

/** The chosen period and the equal-length window just before it, for "vs previous period". */
export function periodWindows(key: IntelligencePeriod) {
  const p = periodOf(key);
  const now = Date.now();
  const to = new Date(Math.min(p.to.getTime(), now));
  const len = to.getTime() - p.from.getTime();
  return {
    period: { key: p.key, label: p.label, from: p.from, to },
    previous: { from: new Date(p.from.getTime() - len), to: p.from },
  };
}

export interface Bucket {
  label: string;
  from: Date;
  to: Date;
}

/** The last 8 weeks (Monday start, India time) or the last 12 calendar months, oldest first. */
export function trendBuckets(g: Granularity): Bucket[] {
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const out: Bucket[] = [];
  if (g === 'month') {
    for (let i = 11; i >= 0; i--) {
      const s = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth() - i, 1);
      const e = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth() - i + 1, 1);
      const label = new Date(s).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
      out.push({ label, from: new Date(s - IST_OFFSET_MS), to: new Date(e - IST_OFFSET_MS) });
    }
    return out;
  }
  const day = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate());
  const monday = day - ((nowIst.getUTCDay() + 6) % 7) * DAY_MS;
  for (let i = 7; i >= 0; i--) {
    const s = monday - i * 7 * DAY_MS;
    const label = new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    out.push({ label, from: new Date(s - IST_OFFSET_MS), to: new Date(s + 7 * DAY_MS - IST_OFFSET_MS) });
  }
  return out;
}

export const inWindow = (d: Date | null | undefined, w: { from: Date; to: Date }) => !!d && d >= w.from && d < w.to;

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const round1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
export const rupees = (x: number | null) => (x == null ? null : Math.round(x));

/** A figure now and in the previous window; the page shows the change. */
export const compare = (current: number | null, previous: number | null) => ({ current, previous });

export const laneName = (t: {
  pickupAddress: { city: string } | null;
  dropAddress: { city: string } | null;
  lane: { origin: string; destination: string } | null;
}) => `${t.pickupAddress?.city ?? t.lane?.origin ?? '?'} → ${t.dropAddress?.city ?? t.lane?.destination ?? '?'}`;
