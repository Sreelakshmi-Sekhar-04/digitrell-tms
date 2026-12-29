import { prisma } from '../../../../lib/prisma';
import { HttpError } from '../../../../errors/http-error';
import { formatTruckNumber } from '../../../../utils/carrier.utils';
import { assignTruckTx, assignmentOptions, checkAssignment } from '../../../carrier/execution/assignment.service';
import type { ActionDefinition } from '../../assistant.types';
import { str } from '../../tools/booking.tools';
import {
  ROLE,
  actorOf,
  dateArg,
  loadByNumber,
  loadLines,
  needRole,
  pickOne,
  resultFor,
  staleLoad,
  stateSignature,
  wrongState,
} from './carrier.shared';

/** Who is assigned now: a change after the card was shown makes it stale. */
const assigned = (t: { truckId: string | null; driverId: string | null }) => `${t.truckId ?? ''}/${t.driverId ?? ''}`;

/**
 * Assign a truck and driver (carrier spec C2, step 4). The same checks as the Assign form, run without writing;
 * an expired paper still blocks, and there is no override through the assistant (the owner does that on the load page).
 */
export const assignTruckAction: ActionDefinition = {
  kind: 'ASSIGN_TRUCK',
  title: 'Assign truck and driver',
  confirmLabel: 'Assign truck',
  tool: {
    name: 'prepare_assign_truck',
    label: 'Checking the truck and driver',
    description:
      'Prepare assigning a truck and driver to a shipment you won. Changes nothing: the user must press Confirm on the card. truck is the registration number (or its last digits) and driver the name, as listed by list_fleet. Leave truck and driver out to use the suggested free truck and driver (the same one the Assign form preselects). If papers are expired it is refused: tell the user to fix the papers (an owner can override on the Shipments screen).',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Shipment number, e.g. SH-1042' },
        truck: { type: 'string', description: 'Truck registration number, or its last digits' },
        driver: { type: 'string', description: 'Driver name' },
        pickupEta: { type: 'string', description: 'Expected arrival at pickup, YYYY-MM-DD, optional' },
      },
      required: ['number'],
    },
  },

  async prepare(ctx, args) {
    needRole(ctx, ROLE.assign);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine || !(['won', 'assigned'] as string[]).includes(state.panel))
      throw wrongState(`${trip.number} is not waiting for a truck (${state.label}).`);
    const [trucks, drivers] = await Promise.all([
      prisma.truck.findMany({ where: { carrierId: ctx.companyId, isActive: true }, orderBy: { number: 'asc' } }),
      prisma.driver.findMany({ where: { carrierId: ctx.companyId, isActive: true }, orderBy: { name: 'asc' } }),
    ]);
    // No truck or driver named: start from the same suggestion the Assign form preselects.
    const options = !str(args.truck) || !str(args.driver) ? await assignmentOptions(ctx.companyId, trip) : null;
    const sug = options?.suggested ?? null;
    if ((!str(args.truck) || !str(args.driver)) && !sug)
      return {
        prepared: false,
        error: [options?.noSuggestion?.message, options?.noSuggestion?.advice].filter(Boolean).join(' ') || 'No free truck and driver fit this shipment.',
      };
    const sugTruck = sug && trucks.find((x) => x.id === sug.truckId);
    const sugDriver = sug && drivers.find((x) => x.id === sug.driverId);
    const t = pickOne(
      trucks,
      str(args.truck) || (sugTruck ? sugTruck.number : ''),
      (x) => [x.number, formatTruckNumber(x.number)],
      'truck',
      (x) => `${formatTruckNumber(x.number)} (${x.truckType})`,
    );
    if ('prepared' in t) return t;
    const d = pickOne(
      drivers,
      str(args.driver) || (sugDriver ? sugDriver.name : ''),
      (x) => [x.name],
      'driver',
      (x) => x.name,
    );
    if ('prepared' in d) return d;
    const pickupEta = dateArg(args.pickupEta, 'pickupEta');
    const input = {
      truckId: t.item.id,
      driverId: d.item.id,
      pickupEta: pickupEta ? new Date(`${pickupEta}T00:00:00.000Z`) : null,
      override: null,
    };
    try {
      await checkAssignment(trip.id, ctx.companyId, actorOf(ctx), input);
    } catch (e) {
      if (e instanceof HttpError && e.code === 'COMPLIANCE_BLOCKED')
        return {
          prepared: false,
          error: `Cannot assign: ${e.fields?.issues ?? e.message}. The assistant cannot override this; the papers must be fixed, or the owner can override on the Shipments screen.`,
        };
      throw e;
    }
    const lines = [
      ...loadLines(state),
      { label: 'Truck', value: `${formatTruckNumber(t.item.number)} (${t.item.truckType})` },
      { label: 'Driver', value: d.item.name },
      { label: 'Papers', value: 'Truck and driver documents are valid' },
    ];
    if (sug) lines.push({ label: 'Suggested', value: sug.reason });
    if (pickupEta) lines.push({ label: 'Pickup ETA', value: pickupEta });
    return {
      payload: { tripId: trip.id, number: trip.number, truckId: t.item.id, driverId: d.item.id, pickupEta },
      lines,
      offerSnapshot: stateSignature(state, assigned(trip)),
    };
  },

  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, assigned, db),

  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.assign);
    const eta = str(payload.pickupEta);
    const after = await assignTruckTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx), {
      truckId: String(payload.truckId),
      driverId: String(payload.driverId),
      pickupEta: eta ? new Date(`${eta}T00:00:00.000Z`) : null,
      override: null,
    });
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `Truck assigned to ${payload.number}`,
      ),
    };
  },
};
