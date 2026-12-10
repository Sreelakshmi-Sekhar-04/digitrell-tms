import { sendAgainTx } from '../../tender/tender.service';
import type { ActionDefinition, ToolContext } from '../assistant.types';
import {
  actorOf,
  inr,
  staleWhen,
  tripFor,
  tripLines,
  tripOfPayload,
  tripPayload,
  tripResult,
  trial,
  TRIP_PROP,
} from './shipper.helpers';

type Sent = Awaited<ReturnType<typeof sendAgainTx>>;
const offerText = (r: Pick<Sent, 'offeredTo' | 'amount' | 'carriers'>) =>
  `${r.offeredTo} at ${inr(r.amount)} (contract rate), ${r.carriers} carrier${r.carriers === 1 ? '' : 's'} in line`;

const preview = (ctx: ToolContext, tripId: string) =>
  trial((db) => sendAgainTx(db, tripId, ctx.companyId, actorOf(ctx)));

/** Shipper: offer the load again from the lowest contract rate after "No carrier accepted" (the Send again button). */
export const sendAgainAction: ActionDefinition = {
  kind: 'SEND_AGAIN',
  title: 'Send to carriers again',
  confirmLabel: 'Send again',
  tool: {
    name: 'prepare_send_again',
    label: 'Preparing to send the shipment again',
    description:
      'Prepare offering a shipment to the carriers again from the lowest contract rate, which is only possible after no carrier accepted. Creates nothing until the user presses Confirm on the card.',
    parameters: { type: 'object', properties: { trip: TRIP_PROP }, required: ['trip'] },
  },
  async prepare(ctx, args) {
    const trip = await tripFor(ctx, args.trip);
    const r = await preview(ctx, trip.id);
    return {
      payload: tripPayload(trip),
      lines: [
        ...tripLines(trip),
        { label: 'Offered first to', value: `${r.offeredTo} at ${inr(r.amount)} (contract rate)` },
        { label: 'Carriers in line', value: String(r.carriers) },
        {
          label: 'What happens',
          value: 'The offer list restarts from the lowest rate; rates are re-read from your rate cards.',
        },
      ],
      offerSnapshot: offerText(r),
    };
  },
  stale: staleWhen(async (ctx, p) => offerText(await preview(ctx, String(p.tripId)))),
  async confirm(tx, ctx, p) {
    const r = await sendAgainTx(tx, String(p.tripId), ctx.companyId, actorOf(ctx));
    const trip = await tripOfPayload(ctx, p);
    return {
      result: tripResult(trip, `Offered ${trip.number} again, first to ${r.offeredTo} at ${inr(r.amount)}`),
      afterCommit: r.after,
    };
  },
};
