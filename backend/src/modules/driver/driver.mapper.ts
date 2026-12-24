import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import { LICENCE_WARNING_DAYS } from '../../constants/carrier.constants';
import { dayNum } from '../carrier/fleet/occupancy';

/**
 * Driver-only views. Every field is listed here on purpose (an allowlist): a driver never gets the awarded
 * amount, budget, invoices, margin, rate cards, advance references or UPI details used, other drivers or
 * the people who decided. Do not spread a database row into any of these.
 */

export const expenseView = (
  e: {
    id: string;
    tripId: string;
    type: string;
    amount: unknown;
    note: string | null;
    status: string;
    source: string;
    receiptFileId: string | null;
    rejectReason: string | null;
    createdAt: Date;
    decidedAt: Date | null;
  },
  tripNumber: string | null,
) => ({
  id: e.id,
  tripId: e.tripId,
  tripNumber,
  type: e.type,
  amount: toNumber(e.amount as { toString(): string }),
  note: e.note,
  status: e.status,
  addedBy: e.source,
  hasReceipt: !!e.receiptFileId,
  rejectReason: e.rejectReason,
  createdAt: e.createdAt,
  decidedAt: e.decidedAt,
});

/** The driver's own advance: what was handed over, never the UPI reference, who gave it or the trip's cap. */
export const advanceView = (a: {
  id: string;
  kind: string;
  amount: unknown;
  purpose: string;
  mode: string;
  paidAt: Date | null;
  createdAt: Date;
}) => ({
  id: a.id,
  kind: a.kind,
  amount: toNumber(a.amount as { toString(): string }),
  purpose: a.purpose,
  mode: a.mode,
  paidAt: a.paidAt ?? a.createdAt,
});

export const leaveView = (l: {
  id: string;
  fromDate: Date;
  toDate: Date;
  reason: string | null;
  status: string;
  requestedBy: string;
  rejectReason: string | null;
  createdAt: Date;
  cancelledAt: Date | null;
}) => ({
  id: l.id,
  from: isoDate(l.fromDate),
  to: isoDate(l.toDate),
  reason: l.reason,
  status: l.cancelledAt ? 'CANCELLED' : l.status,
  requestedBy: l.requestedBy,
  rejectReason: l.rejectReason,
  createdAt: l.createdAt,
});

/** "OK", "EXPIRING" (under 30 days), "EXPIRED" or "MISSING", with the days left. */
export function licenceState(expiry: Date | null) {
  if (!expiry) return { state: 'MISSING' as const, daysLeft: null };
  const daysLeft = dayNum(expiry) - dayNum(new Date());
  const state = daysLeft < 0 ? 'EXPIRED' : daysLeft < LICENCE_WARNING_DAYS ? 'EXPIRING' : 'OK';
  return { state: state as 'OK' | 'EXPIRING' | 'EXPIRED', daysLeft };
}
