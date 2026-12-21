export const HOUR_MS = 3600_000;
/** Fixed thresholds of the health rule (shared with the Home dashboard rules). */
export const AT_RISK_HOURS = 6;
export const STALE_TRACKING_HOURS = 12;
export type TripHealth = 'on-track' | 'at-risk' | 'delayed';

/**
 * Fixed rule shared by the at-risk facts and the Home dashboard.
 * Only a trip on the road (IN_TRANSIT, or ON_HOLD after a reported problem) can be late: past promised ETA = delayed; within 6 hours of it,
 * or no location update for 12 hours or more = at risk (not counted while on hold: the truck is stopped). Every other active trip is on track.
 */
export function tripHealth(
  t: { status: string; promisedEta: Date | null; eta: Date | null; lastUpdateAt: Date | null },
  now = Date.now(),
): { health: TripHealth; reasons: string[]; due: number | null; last: number | null } {
  const due = (t.promisedEta ?? t.eta)?.getTime() ?? null;
  const last = t.lastUpdateAt?.getTime() ?? null;
  const held = t.status === 'ON_HOLD';
  if (t.status !== 'IN_TRANSIT' && !held) return { health: 'on-track', reasons: [], due, last };
  const reasons: string[] = [];
  if (due != null && due - now <= AT_RISK_HOURS * HOUR_MS) reasons.push(due < now ? 'past promised ETA' : 'within 6 hours of promised ETA');
  if (held) reasons.push('on hold after a reported problem');
  else if (last == null || now - last >= STALE_TRACKING_HOURS * HOUR_MS) reasons.push('no location update for 12 hours or more');
  const health: TripHealth = due != null && due < now ? 'delayed' : reasons.length ? 'at-risk' : 'on-track';
  return { health, reasons, due, last };
}
