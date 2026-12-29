import { TRACKING_EVENTS } from '../../../../constants/trip.constants';
import { CARRIER_REASONS, REASON_LABELS } from '../../../../constants/trip-reason.constants';
import { badRequest, HttpError } from '../../../../errors/http-error';
import { checkDelivered, markDeliveredTx, planEvent, recordEventTx, type EventReason } from '../../../carrier/execution/on-road.service';
import { validateReason } from '../../../trips/trip-reason.service';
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
      'Prepare a driver step on a shipment: REACHED_PICKUP, LOADED, LOCATION (needs location) or REACHED_DROP. Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Shipment number, e.g. SH-1042' },
        step: { type: 'string', enum: [...TRACKING_EVENTS] },
        location: { type: 'string', description: 'Where the truck is (needed for LOCATION)' },
        eta: { type: 'string', description: 'Only when the user gave a new arrival time at the drop, YYYY-MM-DDTHH:mm (India time)' },
        reasonCategory: { type: 'string', enum: Object.keys(CARRIER_REASONS), description: 'Why the arrival is late. Only when the tool said a reason is needed, or the user gave one' },
        reasonNote: { type: 'string', description: 'Short note on the reason; required for OTHER' },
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
    const category = str(args.reasonCategory).toUpperCase();
    if (category === 'OTHER' && !str(args.reasonNote))
      return {
        prepared: false,
        error: 'Add a short note saying why the shipment is late.',
        fields: { note: 'Add a short note saying why the shipment is late.' } as Record<string, string>,
      };
    const reason = category ? { category, note: validateReason('CARRIER', { category, note: str(args.reasonNote) || null }) } : null;
    let plan;
    try {
      plan = await planEvent(trip.id, ctx.companyId, { type, location: location || null, eta: eta ? new Date(eta) : null, reason });
    } catch (e) {
      if (!(e instanceof HttpError) || e.code !== 'REASON_REQUIRED') throw e;
      return {
        prepared: false,
        error: `That arrival time is later than planned. What is the reason: ${Object.values(CARRIER_REASONS).join(', ')}?`,
        fields: { reasonCategory: 'Pick a reason for the delay.' },
      };
    }
    const lines = [...loadLines(state), { label: 'Update', value: STEP_LABEL[type] ?? type }];
    if (plan.location) lines.push({ label: 'Location', value: plan.location });
    if (plan.eta) lines.push({ label: 'ETA at drop', value: istText(plan.eta.toISOString()) });
    if (reason) {
      const label = REASON_LABELS.CARRIER[reason.category]!;
      lines.push({ label: 'Reason', value: reason.note ? `${label} · ${reason.note}` : label });
    }
    return {
      payload: { tripId: trip.id, number: trip.number, type, location, eta, ...(reason ? { reason } : {}) },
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
      reason: (payload.reason as EventReason | undefined) ?? null,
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
      'Prepare marking a shipment delivered with the units received in good order, damaged and missing (the three must add up to the packages booked), and the delivery code the consignee received at Reached drop. Changes nothing: the user must press Confirm on the card. Ask the user for the quantities and the code (not needed when the shipper already confirmed receipt). If the consignee refused the goods, the delivery cannot be marked here: record the refusal on the load page.',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Shipment number, e.g. SH-1042' },
        goodQty: { type: 'number', description: 'Units received in good order' },
        damagedQty: { type: 'number', description: 'Damaged units (0 if none)' },
        shortQty: { type: 'number', description: 'Missing units (0 if none)' },
        remarks: { type: 'string', description: 'Optional, up to 200 characters' },
        otp: { type: 'string', description: 'The delivery code the consignee received (6 digits)' },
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
      shortQty: args.shortQty == null || args.shortQty === '' ? 0 : qty(args.shortQty, 'shortQty'),
      remarks: str(args.remarks).slice(0, 200) || null,
      otp: str(args.otp).replace(/\D/g, '').slice(0, 12) || null,
    };
    await checkDelivered(trip.id, ctx.companyId, d);
    const lines = [
      ...loadLines(state),
      { label: 'Good order', value: `${d.goodQty} units` },
      { label: 'Damaged', value: `${d.damagedQty} units` },
    ];
    if (d.shortQty) lines.push({ label: 'Missing', value: `${d.shortQty} units` });
    if (d.remarks) lines.push({ label: 'Remarks', value: d.remarks });
    // The code is checked on Confirm; the card never shows it.
    lines.push({ label: 'Delivery code', value: d.otp ? 'Entered' : 'Not entered' });
    return { payload: { tripId: trip.id, number: trip.number, ...d }, lines, offerSnapshot: stateSignature(state) };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const after = await markDeliveredTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx), {
      goodQty: Number(payload.goodQty),
      damagedQty: Number(payload.damagedQty),
      shortQty: Number(payload.shortQty ?? 0),
      remarks: str(payload.remarks) || null,
      otp: str(payload.otp) || null,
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
