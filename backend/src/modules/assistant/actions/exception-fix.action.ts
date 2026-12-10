import { HttpError } from '../../../errors/http-error';
import { istDateTime } from '../../../utils/date.utils';
import { parseRejection } from '../../approvals/approval.validation';
import type { TripFull } from '../../tender/tender.service';
import { decideFixTx, type Proposal } from '../../trips/exception.service';
import { redact } from '../assistant.redact';
import type { ActionDefinition, PreparedAction, SummaryLine, ToolContext } from '../assistant.types';
import { peopleNames } from '../tools/tool.helpers';
import {
  actorOf,
  inr,
  staleWhen,
  trial,
  tripFor,
  tripLines,
  tripOfPayload,
  tripPayload,
  tripResult,
  TRIP_PROP,
} from './shipper.helpers';

/** The fix the carrier proposed that now waits for the shipper, with what it costs. */
function waitingFix(trip: TripFull) {
  const ex = trip.exceptions.find((x) => x.status === 'AWAITING_SHIPPER');
  if (!ex) throw new HttpError(409, 'WRONG_STATE', 'There is no fix waiting for your decision.');
  return { ex, p: ex.proposal as unknown as Proposal };
}
const snapshotOf = (trip: TripFull) => {
  const { ex, p } = waitingFix(trip);
  return `${ex.id}|${p.label}|${p.extraCost}`;
};

async function card(ctx: ToolContext, trip: TripFull, decision: SummaryLine[], extra = {}): Promise<PreparedAction> {
  const { ex, p } = waitingFix(trip);
  const names = await peopleNames(ctx.companyId, trip.carrierId ? [trip.carrierId] : []);
  const lines: SummaryLine[] = [
    ...tripLines(trip),
    { label: 'Problem', value: redact(ex.description, names) ?? '' },
    { label: 'Proposed fix', value: redact(p.label, names) ?? '' },
    { label: 'Extra cost', value: `${inr(p.extraCost)}, billed to ${p.payer === 'SHIPPER' ? 'you' : 'the carrier'}` },
  ];
  if (p.newEta) lines.push({ label: 'New ETA', value: istDateTime(p.newEta) });
  return {
    payload: { ...tripPayload(trip), ...extra },
    lines: [...lines, ...decision],
    offerSnapshot: snapshotOf(trip),
  };
}

const staleFix = staleWhen(async (ctx, p, db) => snapshotOf(await tripOfPayload(ctx, p, db)));

/** Shipper: approve the carrier's proposed fix for a problem on the road (the Approve fix button). Approval limit is the service's. */
export const approveFixAction: ActionDefinition = {
  kind: 'APPROVE_FIX',
  title: 'Approve the fix',
  confirmLabel: 'Approve fix',
  tool: {
    name: 'prepare_approve_fix',
    label: 'Preparing the approval',
    description:
      "Prepare approving the carrier's proposed fix for a problem on a shipment (breakdown, delay) when it costs the shipper money. Approves nothing until the user presses Confirm. Your approval limit is checked.",
    parameters: { type: 'object', properties: { trip: TRIP_PROP }, required: ['trip'] },
  },
  async prepare(ctx, args) {
    const trip = await tripFor(ctx, args.trip);
    waitingFix(trip);
    await trial((db) => decideFixTx(db, trip.id, ctx.companyId, actorOf(ctx), true, null));
    return card(ctx, trip, [{ label: 'Decision', value: 'Approve' }]);
  },
  stale: staleFix,
  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p);
    const after = await decideFixTx(tx, trip.id, ctx.companyId, actorOf(ctx), true, null);
    return { result: tripResult(trip, `Approved the fix on ${trip.number}`), afterCommit: after };
  },
};

/** Shipper: reject the carrier's proposed fix; a reason is required so the carrier can propose something else. */
export const rejectFixAction: ActionDefinition = {
  kind: 'REJECT_FIX',
  title: 'Reject the fix',
  confirmLabel: 'Reject fix',
  tool: {
    name: 'prepare_reject_fix',
    label: 'Preparing the rejection',
    description:
      "Prepare rejecting the carrier's proposed fix for a problem on a shipment. A reason is required: ask the user. Rejects nothing until the user presses Confirm.",
    parameters: {
      type: 'object',
      properties: { trip: TRIP_PROP, reason: { type: 'string', description: 'Why, up to 200 characters' } },
      required: ['trip', 'reason'],
    },
  },
  async prepare(ctx, args) {
    const reason = parseRejection({ reason: args.reason });
    const trip = await tripFor(ctx, args.trip);
    waitingFix(trip);
    await trial((db) => decideFixTx(db, trip.id, ctx.companyId, actorOf(ctx), false, reason));
    return card(
      ctx,
      trip,
      [
        { label: 'Decision', value: 'Reject' },
        { label: 'Reason', value: reason },
      ],
      { reason },
    );
  },
  stale: staleFix,
  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p);
    const after = await decideFixTx(tx, trip.id, ctx.companyId, actorOf(ctx), false, String(p.reason));
    return { result: tripResult(trip, `Rejected the fix on ${trip.number}`), afterCommit: after };
  },
};
