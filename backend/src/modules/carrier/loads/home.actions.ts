import { toNumber } from '../../../utils/number.utils';
import { inr } from '../../../utils/format.utils';
import { istDay } from '../../../utils/date.utils';
import { DAY_MS } from '../../../constants/time.constants';
import type { Actor } from '../../../types/auth.types';
import { CANCEL_WINDOW_MS, EXPIRE_GRACE_MS, EWB_VEHICLE_STATES, type StateLimits } from '../../eway/eway.rules';
import { requirementWith, vehicleMismatchIds } from '../../eway/eway.query';
import { carrierState } from './load-state.mapper';
import type { CarrierTrip } from './load.service';
import type { ExtrasMap } from './load.types';

/**
 * Carrier Home, "Needs your action": one list of everything waiting for this user, from the carrier's own trips and
 * approvals only (no budgets, other carriers' quotes or lost-load winners). Priority is a fixed time rule, never AI.
 */

export type ActionPriority = 'urgent' | 'high' | 'normal';
export type ActionKind =
  | 'QUOTE_REQUEST'
  | 'ASSIGN_TRUCK'
  | 'UPLOAD_POD'
  | 'CREATE_INVOICE'
  | 'CLAIM_RESPONSE'
  | 'INVOICE'
  | 'DRIVER_ADVANCE'
  | 'EWB_MISSING'
  | 'EWB_EXPIRING'
  | 'EWB_VEHICLE_MISMATCH'
  | 'EWB_CANCEL_DUE';

export interface CarrierAction {
  id: string;
  kind: ActionKind;
  ref: string;
  title: string;
  detail: string;
  amount: number | null;
  priority: ActionPriority;
  /** When it closes or must happen by (quote closing, pickup). */
  dueAt: string | null;
  /** Since when it has been waiting (delivery, claim, approval request). */
  waitingSince: string | null;
  href: string;
  /** Button label for the primary action. */
  cta: string;
  /** Set only on approval rows (Approve applies). */
  approvalId: string | null;
  /** Advance given by the viewer: someone else must approve it. */
  ownRequest: boolean;
}

export const ACTION_ROWS = 20;
const HOUR = 3600_000;
const RANK = { urgent: 0, high: 1, normal: 2 } as const;
const OPS = ['OWNER', 'TRAFFIC_MANAGER'];
const BILL = ['OWNER', 'ACCOUNTS'];
const IST = 'Asia/Kolkata';

const can = (by: Actor, roles: readonly string[]) => by.roles.some((r) => roles.includes(r));
const day = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST });
const time = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: IST });
/** "12:26" today, otherwise "28 Dec, 14:30". */
const closesText = (d: Date) => (istDay(d) === istDay(new Date()) ? time(d) : `${day(d)}, ${time(d)}`);
/** Time left rule: within `urgent` hours is urgent, within `high` hours is high. */
const byDue = (at: Date, urgent: number, high: number): ActionPriority => {
  const left = at.getTime() - Date.now();
  return left <= urgent * HOUR ? 'urgent' : left <= high * HOUR ? 'high' : 'normal';
};
/** Age rule: over 3 days is urgent, over 1 day is high. */
const byAge = (since: Date): ActionPriority => {
  const age = Date.now() - since.getTime();
  return age > 3 * DAY_MS ? 'urgent' : age > DAY_MS ? 'high' : 'normal';
};

interface ApprovalRow {
  id: string;
  kind: 'INVOICE' | 'DRIVER_ADVANCE';
  tripId: string | null;
  ref: string;
  summary: string;
  reason: string;
  amount?: number;
  createdAt: string;
  ownRequest?: boolean;
}

/** Open e-way bill work on one of this carrier's trips (fixed rules; the owner or traffic manager acts on them). */
function ewbActions(t: CarrierTrip, href: string, limits: StateLimits): CarrierAction[] {
  const base = { amount: null, dueAt: null, waitingSince: null, approvalId: null, ownRequest: false };
  const out: CarrierAction[] = [];
  const now = Date.now();
  const live = t.ewayBills.filter((e) => e.status === 'ACTIVE');
  if (t.status === 'CANCELLED') {
    // The shipper cancelled: bills made through the provider can still be cancelled for 24 hours; after that they expire.
    for (const e of live.filter((x) => x.source !== 'MANUAL' && x.generatedAt)) {
      const by = new Date(e.generatedAt!.getTime() + CANCEL_WINDOW_MS);
      if (by.getTime() > now)
        out.push({
          ...base,
          id: `ewb-cancel-${e.id}`,
          kind: 'EWB_CANCEL_DUE',
          ref: t.number,
          title: `${t.number} cancelled: e-way bill ${e.number} is still active`,
          detail: `cancel it by ${closesText(by)}`,
          priority: byDue(by, 4, 12),
          dueAt: by.toISOString(),
          href,
          cta: 'Cancel e-way bill',
        });
    }
    return out;
  }
  if (!(EWB_VEHICLE_STATES as readonly string[]).includes(t.status)) return out;
  if (!t.ewbOverrideAt) {
    const pickup = t.reportingAt ?? t.pickupDate;
    for (const r of requirementWith(t, limits).perInvoice) {
      if (r.required !== true || live.some((e) => e.invoiceId === r.invoiceId)) continue;
      out.push({
        ...base,
        id: `ewb-missing-${t.id}-${r.invoiceId}`,
        kind: 'EWB_MISSING',
        ref: t.number,
        title: `${t.number} invoice ${r.invoiceNumber} needs an e-way bill`,
        detail: r.reason,
        priority: pickup ? byDue(pickup, 12, 24) : 'high',
        dueAt: pickup ? pickup.toISOString() : null,
        href,
        cta: 'Generate e-way bill',
      });
    }
  }
  for (const e of live) {
    if (!e.validUntil) continue;
    const left = e.validUntil.getTime() - now;
    if (left > EXPIRE_GRACE_MS) continue;
    out.push({
      ...base,
      id: `ewb-expiring-${e.id}`,
      kind: 'EWB_EXPIRING',
      ref: t.number,
      title: `${t.number} e-way bill ${e.number} ${left <= 0 ? 'has expired' : 'expires soon'}`,
      detail: left <= 0 ? 'expired: extend it now' : `valid until ${closesText(e.validUntil)}`,
      priority: left <= 2 * HOUR ? 'urgent' : 'high',
      dueAt: e.validUntil.toISOString(),
      href,
      cta: 'Extend',
    });
  }
  const mismatched = vehicleMismatchIds(t);
  if (mismatched.length)
    out.push({
      ...base,
      id: `ewb-vehicle-${t.id}`,
      kind: 'EWB_VEHICLE_MISMATCH',
      ref: t.number,
      title: `${t.number} truck changed to ${t.truckNumber}`,
      detail: `update the vehicle on ${mismatched.length} e-way bill${mismatched.length === 1 ? '' : 's'}`,
      priority: t.status === 'IN_TRANSIT' ? 'urgent' : 'high',
      href,
      cta: 'Update vehicle',
    });
  return out;
}

export function buildActions(
  trips: CarrierTrip[],
  carrierId: string,
  by: Actor,
  extras: ExtrasMap,
  approvals: ApprovalRow[],
  limits: StateLimits = new Map(),
): { items: CarrierAction[]; count: number } {
  const out: CarrierAction[] = [];
  const base = { amount: null, dueAt: null, waitingSince: null, approvalId: null, ownRequest: false };

  for (const t of trips) {
    const href = `/carrier/shipments/${t.id}`;
    const route = `${t.pickupAddress?.city ?? t.lane?.origin ?? '?'} → ${t.dropAddress?.city ?? t.lane?.destination ?? '?'}`;
    const mine = t.carrierId === carrierId;

    if (!mine) {
      // 1. New quote request: open and not yet quoted or passed.
      const q = t.quotes.find((x) => x.carrierId === carrierId);
      if (can(by, OPS) && carrierState(t, carrierId, extras.get(t.id)).panel === 'offer' && q) {
        out.push({
          ...base,
          id: `quote-${t.id}`,
          kind: 'QUOTE_REQUEST',
          ref: t.number,
          title: `${t.number} ${route} · ${t.truckType}${t.pickupDate ? ` · pickup ${day(t.pickupDate)}` : ''}`,
          detail: q.respondBy ? `closes ${closesText(q.respondBy)}` : 'quote requested',
          priority: q.respondBy ? byDue(q.respondBy, 2, 6) : 'normal',
          dueAt: q.respondBy ? q.respondBy.toISOString() : null,
          waitingSince: q.respondBy ? null : (q.offeredAt?.toISOString() ?? null),
          href,
          cta: 'Quote',
        });
      }
      continue;
    }

    // 2. Awarded to you, truck and driver not assigned.
    if (can(by, OPS) && (t.status === 'AWARDED' || t.status === 'SOURCING_TRUCK')) {
      const pickup = t.reportingAt ?? t.pickupDate;
      const amount = toNumber(t.awardedAmount);
      out.push({
        ...base,
        id: `assign-${t.id}`,
        kind: 'ASSIGN_TRUCK',
        ref: t.number,
        title: `${t.number} awarded${amount != null ? ` at ${inr(amount)}` : ''}`,
        detail: pickup ? `pickup ${day(pickup)}${t.reportingAt ? ` ${time(t.reportingAt)}` : ''}` : 'pickup date not set',
        amount,
        priority: pickup ? byDue(pickup, 12, 24) : 'normal',
        dueAt: pickup ? pickup.toISOString() : null,
        waitingSince: pickup ? null : (t.awardedAt?.toISOString() ?? null),
        href,
        cta: 'Assign truck',
      });
      continue;
    }

    if (can(by, OPS)) out.push(...ewbActions(t, href, limits));

    if (t.status !== 'DELIVERED' && t.status !== 'POD_RECEIVED') continue;
    const since = t.deliveredAt ?? t.updatedAt;
    const delivered = `${t.number} delivered ${day(t.deliveredAt ?? since)}`;

    // 4. Claim raised against you, waiting for your answer (blocks the invoice).
    if (can(by, OPS)) {
      for (const c of t.claims.filter((x) => x.status === 'RAISED')) {
        out.push({
          ...base,
          id: `claim-${c.id}`,
          kind: 'CLAIM_RESPONSE',
          ref: t.number,
          title: `${t.number} claim ${c.number} raised · ${inr(toNumber(c.amount) ?? 0)}`,
          detail: 'claim needs your answer',
          amount: toNumber(c.amount),
          priority: byAge(c.createdAt),
          waitingSince: c.createdAt.toISOString(),
          href,
          cta: 'Respond',
        });
      }
    }

    if (t.status === 'DELIVERED') {
      // 3a. Delivered, POD not uploaded.
      if (can(by, OPS) && !t.documents.some((d) => d.kind === 'POD' && !d.isVoid))
        out.push({
          ...base,
          id: `pod-${t.id}`,
          kind: 'UPLOAD_POD',
          ref: t.number,
          title: `${delivered} · POD missing`,
          detail: 'upload the signed POD',
          priority: byAge(since),
          waitingSince: since.toISOString(),
          href,
          cta: 'Upload POD',
        });
    } else if (
      // 3b. POD accepted, invoice not raised. An open claim holds the invoice; a pending owner approval is its own row.
      can(by, BILL) &&
      !t.claims.some((x) => x.status === 'RAISED') &&
      extras.get(t.id)?.invoiceApproval !== 'PENDING'
    ) {
      const amount = toNumber(t.awardedAmount);
      out.push({
        ...base,
        id: `invoice-${t.id}`,
        kind: 'CREATE_INVOICE',
        ref: t.number,
        title: `${delivered} · invoice not raised`,
        detail: extras.get(t.id)?.invoiceApproval === 'REJECTED' ? 'owner rejected the last invoice' : 'send the invoice',
        amount,
        priority: byAge(since),
        waitingSince: since.toISOString(),
        href,
        cta: 'Create invoice',
      });
    }
  }

  // 5 and 6. Approvals the caller may decide (the callers pass [] for roles that cannot).
  for (const a of approvals) {
    const since = new Date(a.createdAt);
    out.push({
      id: `approval-${a.id}`,
      kind: a.kind,
      ref: a.ref,
      title: `${a.ref} ${a.summary}`,
      detail: a.reason,
      amount: a.amount ?? null,
      priority: Date.now() - since.getTime() > DAY_MS ? 'high' : 'normal',
      dueAt: null,
      waitingSince: a.createdAt,
      href: '/carrier/approvals',
      cta: 'Review',
      approvalId: a.id,
      ownRequest: a.kind === 'DRIVER_ADVANCE' && !!a.ownRequest,
    });
  }

  const key = (a: CarrierAction) => +new Date(a.dueAt ?? a.waitingSince ?? 0);
  out.sort((a, b) => RANK[a.priority] - RANK[b.priority] || key(a) - key(b));
  return { items: out.slice(0, ACTION_ROWS), count: out.length };
}
