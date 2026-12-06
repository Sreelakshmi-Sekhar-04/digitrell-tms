import { acceptPodTx, markHardCopyTx } from '../../billing/billing.service';
import { redact } from '../assistant.redact';
import type { ActionDefinition, SummaryLine } from '../assistant.types';
import { peopleNames } from '../tools/tool.helpers';
import {
  actorOf,
  staleWhen,
  trial,
  tripFor,
  tripLines,
  tripOfPayload,
  tripPayload,
  tripResult,
  TRIP_PROP,
} from './shipper.helpers';

const ONLY_TRIP = { type: 'object', properties: { trip: TRIP_PROP }, required: ['trip'] };

/** Shipper: accept a proof of delivery that needed review (remarks, damage or no QR match). */
export const acceptPodAction: ActionDefinition = {
  kind: 'ACCEPT_POD',
  title: 'Accept proof of delivery',
  confirmLabel: 'Accept POD',
  tool: {
    name: 'prepare_accept_pod',
    label: 'Preparing to accept the POD',
    description:
      'Prepare accepting the proof of delivery of a delivered shipment that waits for review. After it, the carrier can invoice. Accepts nothing until the user presses Confirm.',
    parameters: ONLY_TRIP,
  },
  async prepare(ctx, args) {
    const trip = await tripFor(ctx, args.trip);
    await trial((db) => acceptPodTx(db, trip.id, ctx.companyId, actorOf(ctx)));
    const names = await peopleNames(ctx.companyId, trip.carrierId ? [trip.carrierId] : []);
    const lines: SummaryLine[] = [...tripLines(trip)];
    if (trip.goodQty != null || trip.damagedQty != null)
      lines.push({ label: 'Delivered', value: `${trip.goodQty ?? 0} in good order, ${trip.damagedQty ?? 0} damaged` });
    if (trip.deliveryRemarks) lines.push({ label: 'Remarks', value: redact(trip.deliveryRemarks, names) ?? '' });
    const open = trip.claims.filter((c) => c.status === 'RAISED').length;
    if (open) lines.push({ label: 'Open claims', value: String(open) });
    lines.push({ label: 'What happens', value: 'The carrier is told it can raise the invoice.' });
    return { payload: tripPayload(trip), lines, offerSnapshot: trip.status };
  },
  stale: staleWhen(async (ctx, p, db) => (await tripOfPayload(ctx, p, db)).status),
  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p);
    const after = await acceptPodTx(tx, trip.id, ctx.companyId, actorOf(ctx));
    return { result: tripResult(trip, `Accepted the proof of delivery for ${trip.number}`), afterCommit: after };
  },
};

/** Shipper: record that the original signed LR (hard copy POD) reached the office. */
export const hardCopyAction: ActionDefinition = {
  kind: 'MARK_HARD_COPY',
  title: 'Hard copy received',
  confirmLabel: 'Mark received',
  tool: {
    name: 'prepare_mark_hard_copy',
    label: 'Preparing the hard copy note',
    description:
      'Prepare marking the original (hard copy) proof of delivery of a shipment as received. The POD photo must be accepted first. Records nothing until the user presses Confirm.',
    parameters: ONLY_TRIP,
  },
  async prepare(ctx, args) {
    const trip = await tripFor(ctx, args.trip);
    await trial((db) => markHardCopyTx(db, trip.id, ctx.companyId, actorOf(ctx)));
    return {
      payload: tripPayload(trip),
      lines: [...tripLines(trip), { label: 'What happens', value: 'The original LR is recorded as received.' }],
      offerSnapshot: String(trip.podHardCopyAt ?? ''),
    };
  },
  stale: staleWhen(async (ctx, p, db) => String((await tripOfPayload(ctx, p, db)).podHardCopyAt ?? '')),
  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p);
    const after = await markHardCopyTx(tx, trip.id, ctx.companyId, actorOf(ctx));
    return { result: tripResult(trip, `Marked the hard copy received for ${trip.number}`), afterCommit: after };
  },
};
