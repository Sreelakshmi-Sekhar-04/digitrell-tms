import { inr } from '../../../../utils/format.utils';
import { acceptContractRateTx } from '../../../tender/carrier-quote.service';
import { acceptOfferTx, declineOfferTx } from '../../../tender/tender.service';
import type { ActionDefinition, SummaryLine } from '../../assistant.types';
import { str } from '../../tools/booking.tools';
import {
  ROLE,
  loadByNumber,
  loadLines,
  needRole,
  resultFor,
  staleLoad,
  stateSignature,
  wrongState,
  istText,
  type LoadState,
  type SignatureExtra,
} from './carrier.shared';

const NUMBER = { type: 'string', description: 'Shipment number as shown in the app, e.g. SH-1042' };

/** The offer card lines: only what the load page shows this carrier (its own contract rate, never other offers). */
function offerLines(s: LoadState): SummaryLine[] {
  const lines = loadLines(s);
  if (s.pickupDate) lines.push({ label: 'Pickup date', value: s.pickupDate });
  if (s.material) lines.push({ label: 'Material', value: s.material });
  if (s.weightTonnes != null) lines.push({ label: 'Weight', value: `${s.weightTonnes} t` });
  if (s.truckType) lines.push({ label: 'Truck', value: s.truckType });
  if (s.amount != null) lines.push({ label: 'Contract rate', value: inr(s.amount) });
  if (s.respondBy) lines.push({ label: 'Answer by', value: istText(new Date(s.respondBy).toISOString()) });
  return lines;
}

async function prepareOffer(ctx: Parameters<ActionDefinition['prepare']>[0], args: Record<string, unknown>) {
  needRole(ctx, ROLE.answer);
  const { trip, state } = await loadByNumber(ctx, args.number);
  if (state.panel !== 'offer') throw wrongState(`${trip.number} is not an open offer (${state.label}).`);
  return { trip, state };
}

/** Accepting awards the shipment or, on a broadcast, only sends the rate: a card shown for one is stale for the other. */
const offerMode: SignatureExtra = (trip) => trip.sourcingMode ?? 'WATERFALL';

/**
 * Accept the offer at the contract rate, as the shipment page does: a broadcast sends that rate as the quote and the
 * shipper awards; any other offer awards the load at once. The amount is never taken from the chat.
 */
export const acceptOfferAction: ActionDefinition = {
  kind: 'ACCEPT_OFFER',
  title: 'Accept shipment',
  confirmLabel: 'Accept shipment',
  tool: {
    name: 'prepare_accept_offer',
    label: 'Preparing the acceptance',
    description:
      'Prepare accepting an offered shipment at its contract rate. Changes nothing: the user must press Confirm on the card.',
    parameters: { type: 'object', properties: { number: NUMBER }, required: ['number'] },
  },
  async prepare(ctx, args) {
    const { trip, state } = await prepareOffer(ctx, args);
    const broadcast = trip.sourcingMode === 'BROADCAST';
    // No contract rate on this lane: there is nothing to accept, the carrier prices it on the shipment page.
    if (broadcast && !trip.quotes.some((q) => q.carrierId === ctx.companyId && q.rateCardLineId))
      throw wrongState(`${trip.number} needs your own rate. Open the shipment, enter it and press Send quote.`);
    const lines = offerLines(state);
    if (broadcast) lines.push({ label: 'After you accept', value: 'This is sent as your quote; the shipper then awards one carrier' });
    return {
      payload: { tripId: trip.id, number: trip.number, broadcast },
      lines,
      offerSnapshot: stateSignature(state, offerMode(trip, state)),
    };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, offerMode, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.answer);
    const accept = payload.broadcast ? acceptContractRateTx : acceptOfferTx;
    const after = await accept(tx, String(payload.tripId), ctx.companyId, ctx.user.id);
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        payload.broadcast ? `Quote sent for ${payload.number}, waiting for the shipper to award` : `Accepted ${payload.number}`,
      ),
    };
  },
};

/** Decline or pass on an offer (the screen's Pass button); the shipper's list moves on to the next carrier. */
export const declineOfferAction: ActionDefinition = {
  kind: 'DECLINE_OFFER',
  title: 'Pass on shipment',
  confirmLabel: 'Pass on this shipment',
  danger: true,
  tool: {
    name: 'prepare_decline_offer',
    label: 'Preparing to pass',
    description:
      'Prepare declining (passing on) an offered shipment, with an optional reason. Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: { number: NUMBER, reason: { type: 'string', description: 'Why, optional, up to 200 characters' } },
      required: ['number'],
    },
  },
  async prepare(ctx, args) {
    const { trip, state } = await prepareOffer(ctx, args);
    const reason = str(args.reason).slice(0, 200);
    const lines = offerLines(state);
    if (reason) lines.push({ label: 'Reason', value: reason });
    return {
      payload: { tripId: trip.id, number: trip.number, reason },
      lines,
      offerSnapshot: stateSignature(state),
    };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.answer);
    const after = await declineOfferTx(
      tx,
      String(payload.tripId),
      ctx.companyId,
      ctx.user.id,
      str(payload.reason) || undefined,
    );
    return {
      afterCommit: after,
      result: resultFor({ id: String(payload.tripId), number: String(payload.number) }, `Passed on ${payload.number}`),
    };
  },
};
