import { listApprovals, approveTx, rejectTx, type ApprovalItem } from '../../approvals/approval.service';
import { parseRejection } from '../../approvals/approval.validation';
import { loadTrip } from '../../tender/tender.service';
import { redact } from '../assistant.redact';
import type { ActionDefinition, PreparedAction, SummaryLine, ToolContext, ToolError } from '../assistant.types';
import { peopleNames } from '../tools/tool.helpers';
import { actorOf, inr, staleWhen, trial, tripResult } from './shipper.helpers';

const KINDS = ['PAYMENT', 'CLAIM', 'EXCEPTION'] as const;
const KIND_LABEL: Record<string, string> = { PAYMENT: 'Payment', CLAIM: 'Claim', EXCEPTION: 'Exception fix' };

const PROPS = {
  ref: {
    type: 'string',
    description:
      'What to decide: the reference or shipment number shown by list_approvals (invoice number, claim number or shipment number)',
  },
  kind: {
    type: 'string',
    enum: [...KINDS],
    description: 'Only needed when the same reference has several waiting items',
  },
};

const norm = (s: string) => s.trim().toUpperCase();

/** The one waiting item the user means, or what to ask when it is none or several. */
async function findItem(ctx: ToolContext, args: Record<string, unknown>): Promise<ApprovalItem | ToolError> {
  const ref = typeof args.ref === 'string' ? norm(args.ref) : '';
  const kind = typeof args.kind === 'string' ? norm(args.kind) : '';
  const items = (await listApprovals(ctx.companyId)).filter((i) => !kind || i.kind === kind);
  const hits = ref ? items.filter((i) => norm(i.ref) === ref || norm(i.summary).includes(ref)) : items;
  if (hits.length === 1) return hits[0];
  const names = await peopleNames(ctx.companyId);
  const options = (hits.length ? hits : items).slice(0, 8).map((i) => ({
    kind: i.kind,
    reference: i.ref,
    summary: redact(i.summary, names),
    amount: i.amount,
  }));
  return {
    prepared: false,
    problems: [
      {
        problem: !items.length
          ? 'Nothing is waiting in the Approvals inbox.'
          : hits.length
            ? 'Several approvals match; ask which one.'
            : `No waiting approval matches "${String(args.ref ?? '')}"; offer the options.`,
        options,
      },
    ],
  };
}

const snapshotOf = (i: ApprovalItem) => `${i.kind}|${i.amount}`;

async function card(ctx: ToolContext, item: ApprovalItem, decision: SummaryLine[]): Promise<PreparedAction> {
  const trip = await loadTrip(item.tripId, ctx.companyId);
  ctx.trips?.set(trip.number, trip.id);
  const names = await peopleNames(ctx.companyId, trip.carrierId ? [trip.carrierId] : []);
  return {
    payload: { approvalId: item.id, tripId: trip.id, tripNumber: trip.number, kind: item.kind },
    lines: [
      { label: 'Item', value: `${KIND_LABEL[item.kind]} · ${item.ref}` },
      { label: 'What', value: redact(item.summary, names) ?? '' },
      { label: 'Amount', value: inr(item.amount) },
      { label: 'Details', value: redact(item.reason, names) ?? '' },
      ...decision,
    ],
    offerSnapshot: snapshotOf(item),
  };
}

/** Stale when the item is gone or its amount changed since the card. */
const staleItem = staleWhen(async (ctx, p, db) => {
  const now = (await listApprovals(ctx.companyId, db)).find((i) => i.id === p.approvalId);
  return now ? snapshotOf(now) : 'gone';
});

/** Shipper: approve a waiting item in the Approvals inbox (invoice payment, claim, exception fix). Role and approval limit are the service's. */
export const approveItemAction: ActionDefinition = {
  kind: 'APPROVE_ITEM',
  title: 'Approve',
  confirmLabel: 'Approve',
  tool: {
    name: 'prepare_approve_item',
    label: 'Preparing the approval',
    description:
      'Prepare approving one item waiting in the Approvals inbox (an invoice for payment, a claim, or a carrier fix that costs the shipper money). Approves nothing until the user presses Confirm. Your approval limit and role are checked.',
    parameters: { type: 'object', properties: PROPS },
  },
  async prepare(ctx, args) {
    const found = await findItem(ctx, args);
    if ('prepared' in found) return found;
    await trial((db) => approveTx(db, found.id, ctx.companyId, actorOf(ctx)));
    return card(ctx, found, [{ label: 'Decision', value: 'Approve' }]);
  },
  stale: staleItem,
  async confirm(tx, ctx, p) {
    const after = await approveTx(tx, String(p.approvalId), ctx.companyId, actorOf(ctx));
    const trip = await loadTrip(String(p.tripId), ctx.companyId);
    return {
      result: tripResult(trip, `Approved the ${KIND_LABEL[String(p.kind)].toLowerCase()} on ${trip.number}`),
      afterCommit: after,
    };
  },
};

/** Shipper: reject a waiting item in the Approvals inbox; a reason is required (the carrier sees it). */
export const rejectItemAction: ActionDefinition = {
  kind: 'REJECT_ITEM',
  title: 'Reject',
  confirmLabel: 'Reject',
  tool: {
    name: 'prepare_reject_item',
    label: 'Preparing the rejection',
    description:
      'Prepare rejecting one item waiting in the Approvals inbox. A reason is required: ask the user for it. For an invoice this queries it back to the carrier. Rejects nothing until the user presses Confirm.',
    parameters: {
      type: 'object',
      properties: { ...PROPS, reason: { type: 'string', description: 'Why, up to 200 characters' } },
      required: ['reason'],
    },
  },
  async prepare(ctx, args) {
    const reason = parseRejection({ reason: args.reason });
    const found = await findItem(ctx, args);
    if ('prepared' in found) return found;
    await trial((db) => rejectTx(db, found.id, ctx.companyId, actorOf(ctx), reason));
    const c = await card(ctx, found, [
      { label: 'Decision', value: 'Reject' },
      { label: 'Reason', value: reason },
    ]);
    return { ...c, payload: { ...c.payload, reason } };
  },
  stale: staleItem,
  async confirm(tx, ctx, p) {
    const after = await rejectTx(tx, String(p.approvalId), ctx.companyId, actorOf(ctx), String(p.reason));
    const trip = await loadTrip(String(p.tripId), ctx.companyId);
    return {
      result: tripResult(trip, `Rejected the ${KIND_LABEL[String(p.kind)].toLowerCase()} on ${trip.number}`),
      afterCommit: after,
    };
  },
};
