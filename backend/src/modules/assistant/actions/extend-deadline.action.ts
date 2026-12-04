import { istDateTime } from '../../../utils/date.utils';
import { extendDeadlineTx } from '../../trips/exception.service';
import { parseExtend } from '../../trips/trip.validation';
import type { ActionDefinition } from '../assistant.types';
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

/** Shipper: give the carrier now holding the offer more time to answer (the Extend button). */
export const extendDeadlineAction: ActionDefinition = {
  kind: 'EXTEND_DEADLINE',
  title: 'Extend the response time',
  confirmLabel: 'Extend time',
  tool: {
    name: 'prepare_extend_deadline',
    label: 'Preparing the extension',
    description:
      'Prepare giving the carrier that currently holds the offer more time to answer, 1 to 24 hours. Changes nothing until the user presses Confirm.',
    parameters: {
      type: 'object',
      properties: {
        trip: TRIP_PROP,
        hours: { type: 'number', description: 'Extra hours, a whole number from 1 to 24' },
      },
      required: ['trip', 'hours'],
    },
  },
  async prepare(ctx, args) {
    const hours = parseExtend({ hours: args.hours });
    const trip = await tripFor(ctx, args.trip);
    const r = await trial((db) => extendDeadlineTx(db, trip.id, ctx.companyId, actorOf(ctx), hours));
    return {
      payload: { ...tripPayload(trip), hours },
      lines: [
        ...tripLines(trip),
        { label: 'Offer held by', value: r.carrierName },
        { label: 'Extra time', value: `${hours} hour${hours === 1 ? '' : 's'}` },
        { label: 'New response time', value: `${istDateTime(r.deadline)} (India time)` },
      ],
      offerSnapshot: r.carrierName,
    };
  },
  stale: staleWhen(async (ctx, p) => {
    const r = await trial((db) => extendDeadlineTx(db, String(p.tripId), ctx.companyId, actorOf(ctx), Number(p.hours)));
    return r.carrierName;
  }),
  async confirm(tx, ctx, p) {
    const r = await extendDeadlineTx(tx, String(p.tripId), ctx.companyId, actorOf(ctx), Number(p.hours));
    const trip = await tripOfPayload(ctx, p);
    return {
      result: tripResult(trip, `Gave ${r.carrierName} ${Number(p.hours)} more hour(s) on ${trip.number}`),
      afterCommit: r.after,
    };
  },
};
