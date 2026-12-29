import { broadcastEligible } from '../../tender/sourcing.service';
import { freeCarriers } from '../../trips/availability.service';
import { loadWindow } from '../../carrier/fleet/occupancy';
import { broadcastNowTx } from '../../tender/tender.service';
import { getPolicy } from '../../policies/policy.service';
import { QUOTE_WINDOWS, windowLabel } from '../assistant.booking';
import type { ActionDefinition } from '../assistant.types';
import { actorOf, staleWhen, trial, tripFor, tripLines, tripOfPayload, tripPayload, tripResult, TRIP_PROP, routeOf } from './shipper.helpers';

/**
 * Shipper: switch a closed shipment (Contract, or Broadcast with no prices) to Broadcast, asking every eligible
 * carrier for a quote. Same service as the "Broadcast now" button; only ever on the user's confirm.
 */
export const broadcastNowAction: ActionDefinition = {
  kind: 'BROADCAST_NOW',
  title: 'Ask all carriers for quotes',
  confirmLabel: 'Send to all carriers',
  tool: {
    name: 'prepare_broadcast_now',
    label: 'Preparing the broadcast',
    description:
      `Prepare switching a shipment to Broadcast after no carrier accepted the contract offer (or a broadcast got no prices): every eligible carrier is asked to quote and the user awards. Offer it and wait for the user to say yes; never prepare it unasked. Sends nothing until the user presses Confirm. Optional quoteWindowHours, one of ${QUOTE_WINDOWS.join(', ')}.`,
    parameters: {
      type: 'object',
      properties: { trip: TRIP_PROP, quoteWindowHours: { type: 'number' } },
      required: ['trip'],
    },
  },

  async prepare(ctx, args) {
    const trip = await tripFor(ctx, args.trip);
    const hours = args.quoteWindowHours === undefined || args.quoteWindowHours === '' ? undefined : Number(args.quoteWindowHours);
    if (hours !== undefined && !QUOTE_WINDOWS.includes(hours))
      return { prepared: false, error: `The quote window must be one of ${QUOTE_WINDOWS.join(', ')} hours.` };
    // The service's own refusals (not closed yet, no carriers, wrong mode) come out here, before any card.
    const r = await trial((db) => broadcastNowTx(db, trip.id, ctx.companyId, actorOf(ctx), hours));
    const policyHours = (await getPolicy(ctx.companyId)).quoteWindowHours;
    const day = (trip.pickupDate ?? new Date()).toISOString().slice(0, 10);
    const eligible = await broadcastEligible(ctx.companyId, trip.pickupAddress?.city ?? trip.lane?.origin ?? '', trip.dropAddress?.city ?? trip.lane?.destination ?? '', trip.truckType ?? '', day);
    // Only carriers with a free truck and driver that day count, as in the service.
    const open = (await freeCarriers(ctx.companyId, eligible.carriers.map((c) => c.carrierId), trip.truckType ?? '', trip.weightKg != null ? Number(trip.weightKg) / 1000 : null)).on(day, () => loadWindow(trip).end);
    eligible.count = eligible.carriers.filter((c) => open.has(c.carrierId)).length;
    return {
      payload: { ...tripPayload(trip), hours: hours ?? null },
      lines: [
        ...tripLines(trip),
        { label: 'Now', value: `${trip.sourcingMode === 'CONTRACT' ? 'Contract offers' : 'The broadcast'} closed with no carrier awarded` },
        { label: 'Carriers asked', value: `${r.carriers} of ${eligible.count} eligible (carriers that already said no are not asked again)` },
        { label: 'Quote window', value: windowLabel(hours ?? policyHours) },
        { label: 'What happens', value: `Carriers quote for ${routeOf(trip)}; you choose and award a quote yourself. Nothing is awarded automatically.` },
      ],
      offerSnapshot: `${trip.status}|${trip.quotesClosedAt ? 'closed' : 'open'}`,
    };
  },

  stale: staleWhen(async (ctx, p, db) => {
    const t = await tripOfPayload(ctx, p, db);
    return `${t.status}|${t.quotesClosedAt ? 'closed' : 'open'}`;
  }),

  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p, tx);
    const r = await broadcastNowTx(tx, trip.id, ctx.companyId, actorOf(ctx), (p.hours as number | null) ?? undefined);
    return {
      result: tripResult(trip, `Asked ${r.carriers} carrier${r.carriers === 1 ? '' : 's'} to quote on ${trip.number}`),
      afterCommit: r.after,
    };
  },
};
