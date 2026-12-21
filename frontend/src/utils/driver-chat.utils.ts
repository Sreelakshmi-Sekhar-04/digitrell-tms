import type { DriverStep, ProblemKind } from '@/types/driver.types';

/** What a typed or spoken line means for a driver. Only words are matched: there is no AI for drivers. */
export type DriverIntent =
  | { kind: 'greet' }
  | { kind: 'trip' }
  | { kind: 'ack' }
  | { kind: 'step'; step: DriverStep; problem?: ProblemKind }
  | { kind: 'unknown' };

const lev = (a: string, b: string) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
};

/** A word counts as a keyword when it is the same, or (for words of 5+ letters) one slip away; 9+ letters allow two. */
const near = (w: string, k: string) => w === k || (k.length >= 5 && Math.abs(w.length - k.length) <= 2 && lev(w, k) <= (k.length >= 9 ? 2 : 1));

export function parseDriverText(text: string): DriverIntent {
  const t = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return { kind: 'unknown' };
  const words = t.split(' ');
  const has = (...keys: string[]) => keys.some((k) => (k.includes(' ') ? ` ${t} `.includes(` ${k} `) : words.some((w) => near(w, k))));

  if (has('accident', 'crash', 'collision')) return { kind: 'step', step: 'problem', problem: 'ACCIDENT' };
  if (has('breakdown', 'broke down', 'broken', 'puncture', 'engine')) return { kind: 'step', step: 'problem', problem: 'BREAKDOWN' };
  if (has('delay', 'delayed', 'late', 'traffic', 'jam')) return { kind: 'step', step: 'problem', problem: 'DELAY' };
  if (has('problem', 'issue', 'trouble', 'complaint')) return { kind: 'step', step: 'problem', problem: 'OTHER' };
  if (has('pod', 'photo', 'proof', 'receipt', 'upload')) return { kind: 'step', step: 'pod' };
  if (has('delivered', 'delivery', 'unloaded', 'unload', 'unloading done', 'completed', 'complete')) return { kind: 'step', step: 'delivered' };
  if (has('loaded', 'on the way', 'on my way', 'started', 'start', 'left', 'moving', 'on road', 'departed')) return { kind: 'step', step: 'loaded' };
  if (has('drop', 'destination', 'arrived', 'arrive') && !has('pickup', 'pick up')) return { kind: 'step', step: 'reachedDrop' };
  if (has('pickup', 'pick up', 'reached', 'reach', 'loading point')) return { kind: 'step', step: 'reachedPickup' };
  if (has('ok', 'okay', 'seen', 'acknowledge', 'acknowledged', 'ack', 'noted', 'got it')) return { kind: 'ack' };
  if (has('my trip', 'trip', 'status', 'trips', 'where')) return { kind: 'trip' };
  if (has('hi', 'hello', 'hey', 'namaste', 'good morning', 'good evening', 'good afternoon')) return { kind: 'greet' };
  return { kind: 'unknown' };
}
