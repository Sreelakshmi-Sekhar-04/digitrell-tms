import { TRACKING_EVENTS } from '../../../../constants/trip.constants';
import { badRequest } from '../../../../errors/http-error';
import { checkDelivered, markDeliveredTx, planEvent, recordEventTx } from '../../../carrier/execution/on-road.service';
import type { ActionDefinition } from '../../assistant.types';
import { str } from '../../tools/booking.tools';
import {
  ROLE,
  actorOf,
  dateTimeArg,
  istText,
  loadByNumber,
  loadLines,
  needRole,
  resultFor,
  staleLoad,
  stateSignature,
  wrongState,
} from './carrier.shared';

const STEP_LABEL: Record<string, string> = {
  REACHED_PICKUP: 'Reached pickup',
  LOADED: 'Loaded; on the road',
  LOCATION: 'Location update',
  REACHED_DROP: 'Reached drop',
};

/** Record a driver step in order (carrier spec step 15): the same checks as the load page's step buttons. */
export const addTripEventAction: ActionDefinition = {
  kind: 'ADD_TRIP_EVENT',
  title: 'Shipment update',
  confirmLabel: 'Record update',
  tool: {
    name: 'prepare_add_trip_event',
    label: 'Preparing the shipment update',
    description:
      'Prepare a driver step on a shipment: REACHED_PICKUP, LOADED (needs eta unless one is known), LOCATION (needs location) or REACHED_DROP. Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Shipment number, e.g. SH-1042' },
        step: { type: 'string', enum: [...TRACKING_EVENTS] },
        location: { type: 'string', description: 'Where the truck is (needed for LOCATION)' },
        eta: { type: 'string', description: 'Expected arrival at the drop, YYYY-MM-DDTHH:mm (India time)' },
      },
      required: ['number', 'step'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.run);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine) throw wrongState(`${trip.number} is not assigned to your company.`);
    const type = str(args.step).toUpperCase() as (typeof TRACKING_EVENTS)[number];
    if (!(TRACKING_EVENTS as readonly string[]).includes(type))
      throw badRequest(`step must be one of ${TRACKING_EVENTS.join(', ')}.`);
    const location = str(args.location).slice(0, 80);
    const eta = dateTimeArg(args.eta, 'eta');
    const plan = await planEvent(trip.id, ctx.companyId, {
      type,
      location: location || null,
      eta: eta ? new Date(eta) : null,
    });
    const lines = [...loadLines(state), { label: 'Update', value: STEP_LABEL[type] ?? type }];
    if (plan.location) lines.push({ label: 'Location', value: plan.location });
    if (plan.eta) lines.push({ label: 'ETA at drop', value: istText(plan.eta.toISOString()) });
    return {
      payload: { tripId: trip.id, number: trip.number, type, location, eta },
      lines,
      offerSnapshot: stateSignature(state),
    };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const eta = str(payload.eta);
    const after = await recordEventTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx), {
      type: String(payload.type) as (typeof TRACKING_EVENTS)[number],
      location: str(payload.location) || null,
      eta: eta ? new Date(eta) : null,
    });
    const label = STEP_LABEL[String(payload.type)] ?? 'Update';
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `${label} recorded for ${payload.number}`,
      ),
    };
  },
};

const qty = (v: unknown, label: string) => {
  const n = Number(str(v) || 0);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000) throw badRequest(`${label} must be a whole number of units.`);
  return n;
};

/** Mark delivered with the quantities received (carrier spec step 16). Needs Reached drop first when in transit. */
export const markDeliveredAction: ActionDefinition = {
  kind: 'MARK_DELIVERED',
  title: 'Mark delivered',
  confirmLabel: 'Mark delivered',
  tool: {
    name: 'prepare_mark_delivered',
    label: 'Preparing the delivery',
    description:
      'Prepare marking a shipment delivered with the units received in good order and the damaged or short ones. Changes nothing: the user must press Confirm on the card. Ask the user for both quantities.',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Shipment number, e.g. SH-1042' },
        goodQty: { type: 'number', description: 'Units received in good order' },
        damagedQty: { type: 'number', description: 'Damaged or short units (0 if none)' },
        remarks: { type: 'string', description: 'Optional, up to 200 characters' },
      },
      required: ['number', 'goodQty', 'damagedQty'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.run);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine) throw wrongState(`${trip.number} is not assigned to your company.`);
    const d = {
      goodQty: qty(args.goodQty, 'goodQty'),
      damagedQty: qty(args.damagedQty, 'damagedQty'),
      remarks: str(args.remarks).slice(0, 200) || null,
    };
    await checkDelivered(trip.id, ctx.companyId, d);
    const lines = [
      ...loadLines(state),
      { label: 'Good order', value: `${d.goodQty} units` },
      { label: 'Damaged or short', value: `${d.damagedQty} units` },
    ];
    if (d.remarks) lines.push({ label: 'Remarks', value: d.remarks });
    return { payload: { tripId: trip.id, number: trip.number, ...d }, lines, offerSnapshot: stateSignature(state) };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const after = await markDeliveredTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx), {
      goodQty: Number(payload.goodQty),
      damagedQty: Number(payload.damagedQty),
      remarks: str(payload.remarks) || null,
    });
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `${payload.number} marked delivered`,
      ),
    };
  },
};
