import { toNumber } from '../../../utils/number.utils';
import { editBookingTx, type BookingEdit } from '../../trips/exception.service';
import { parseBookingEdit } from '../../trips/trip.validation';
import type { ActionDefinition, SummaryLine } from '../assistant.types';
import {
  actorOf,
  given,
  staleWhen,
  trial,
  tripFor,
  tripLines,
  tripOfPayload,
  tripPayload,
  tripResult,
  TRIP_PROP,
} from './shipper.helpers';
import type { TripFull } from '../../tender/tender.service';

const KEYS = ['pickupDate', 'weightTonnes', 'material', 'receiverContact', 'reference', 'notes'] as const;
const LABEL: Record<(typeof KEYS)[number], string> = {
  pickupDate: 'Pickup date',
  weightTonnes: 'Weight',
  material: 'Material',
  receiverContact: 'Receiver contact',
  reference: 'Reference',
  notes: 'Notes',
};

function before(t: TripFull, k: (typeof KEYS)[number]): string {
  const v =
    k === 'pickupDate'
      ? t.pickupDate?.toISOString().slice(0, 10)
      : k === 'weightTonnes'
        ? t.weightKg == null
          ? undefined
          : `${toNumber(t.weightKg)! / 1000} t`
        : t[k];
  return v ? String(v) : 'empty';
}
const after = (k: (typeof KEYS)[number], v: unknown) =>
  v == null || v === '' ? 'empty' : k === 'weightTonnes' ? `${v} t` : String(v);
const snapshot = (t: TripFull) => `${t.status}|${t.pickupDate?.toISOString()}|${t.weightKg}|${t.material}`;

/** Shipper: edit a booking (the Edit booking drawer). Which fields are open depends on the stage; the service decides. */
export const editBookingAction: ActionDefinition = {
  kind: 'EDIT_BOOKING',
  title: 'Edit booking',
  confirmLabel: 'Save changes',
  tool: {
    name: 'prepare_edit_booking',
    label: 'Preparing the edit',
    description:
      'Prepare changing a booking. Only pickup date, weight, material, receiver contact, reference and notes can change, and date, weight and material only before a carrier is awarded. Give only the fields to change. Changes nothing until the user presses Confirm. A new pickup date restarts the carrier offers.',
    parameters: {
      type: 'object',
      properties: {
        trip: TRIP_PROP,
        pickupDate: { type: 'string', description: 'YYYY-MM-DD' },
        weightTonnes: { type: 'number' },
        material: { type: 'string' },
        receiverContact: { type: 'string', description: 'Empty string clears it' },
        reference: { type: 'string', description: 'Empty string clears it' },
        notes: { type: 'string', description: 'Empty string clears it' },
      },
      required: ['trip'],
    },
  },
  async prepare(ctx, args) {
    const edit: BookingEdit = parseBookingEdit(given(args, KEYS));
    const changed = KEYS.filter((k) => edit[k] !== undefined);
    if (!changed.length) return { prepared: false, error: 'Ask the user which booking fields to change.' };
    const trip = await tripFor(ctx, args.trip);
    const r = await trial((db) => editBookingTx(db, trip.id, ctx.companyId, actorOf(ctx), edit));
    const lines: SummaryLine[] = [
      ...tripLines(trip),
      ...changed.map((k) => ({ label: LABEL[k], value: `${before(trip, k)} → ${after(k, edit[k])}` })),
    ];
    if (r.requoted)
      lines.push({ label: 'What happens', value: 'The offers restart from the lowest carrier for the new date.' });
    return { payload: { ...tripPayload(trip), edit }, lines, offerSnapshot: snapshot(trip) };
  },
  stale: staleWhen(async (ctx, p, db) => snapshot(await tripOfPayload(ctx, p, db))),
  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p);
    const r = await editBookingTx(tx, trip.id, ctx.companyId, actorOf(ctx), p.edit as BookingEdit);
    return {
      result: tripResult(trip, `Updated ${trip.number}${r.requoted ? '; offers restarted' : ''}`),
      afterCommit: r.after,
    };
  },
};
