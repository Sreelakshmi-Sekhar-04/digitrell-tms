import { toNumber } from '../../../utils/number.utils';
import { editBookingTx, type BookingEdit } from '../../trips/exception.service';
import { parseBookingEdit } from '../../trips/trip.validation';
import { deliveryText } from '../../trips/delivery-time';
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

const KEYS = ['pickupDate', 'expectedDeliveryAt', 'weightTonnes', 'receiverContact', 'reference', 'notes'] as const;
const LABEL: Record<(typeof KEYS)[number], string> = {
  pickupDate: 'Pickup date',
  expectedDeliveryAt: 'Expected delivery',
  weightTonnes: 'Weight',
  receiverContact: 'Receiver contact',
  reference: 'Reference',
  notes: 'Notes',
};

function before(t: TripFull, k: (typeof KEYS)[number]): string {
  const v =
    k === 'pickupDate'
      ? t.pickupDate?.toISOString().slice(0, 10)
      : k === 'expectedDeliveryAt'
        ? t.promisedEta && deliveryText(t.promisedEta).replace('T', ' ')
        : k === 'weightTonnes'
        ? t.weightKg == null
          ? undefined
          : `${toNumber(t.weightKg)! / 1000} t`
        : t[k];
  return v ? String(v) : 'empty';
}
const after = (k: (typeof KEYS)[number], v: unknown) =>
  v == null || v === '' ? 'empty' : k === 'weightTonnes' ? `${v} t` : k === 'expectedDeliveryAt' ? String(v).replace('T', ' ') : String(v);
const snapshot = (t: TripFull) => `${t.status}|${t.pickupDate?.toISOString()}|${t.promisedEta?.toISOString()}|${t.weightKg}|${t.material}`;

/** Shipper: edit a booking (the Edit booking drawer). Which fields are open depends on the stage; the service decides. */
export const editBookingAction: ActionDefinition = {
  kind: 'EDIT_BOOKING',
  title: 'Edit booking',
  confirmLabel: 'Save changes',
  tool: {
    name: 'prepare_edit_booking',
    label: 'Preparing the edit',
    description:
      'Prepare changing a booking. Only pickup date, expected delivery time, weight, receiver contact, reference and notes can change, and date and weight only before a carrier is awarded. Materials are changed on the booking screen. Give only the fields to change. Changes nothing until the user presses Confirm. A new pickup date restarts the carrier offers.',
    parameters: {
      type: 'object',
      properties: {
        trip: TRIP_PROP,
        pickupDate: { type: 'string', description: 'YYYY-MM-DD' },
        expectedDeliveryAt: { type: 'string', description: 'When the goods should be delivered, YYYY-MM-DDTHH:mm India time. Can change until delivery' },
        weightTonnes: { type: 'number' },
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
      ...changed.filter((k) => k !== 'expectedDeliveryAt').map((k) => ({ label: LABEL[k], value: `${before(trip, k)} → ${after(k, edit[k])}` })),
      // What will be saved, also when it only moves with the pickup date.
      ...(r.expectedDeliveryAt && (changed.includes('expectedDeliveryAt') || changed.includes('pickupDate'))
        ? [{ label: LABEL.expectedDeliveryAt, value: `${before(trip, 'expectedDeliveryAt')} → ${deliveryText(r.expectedDeliveryAt).replace('T', ' ')}` }]
        : []),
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
