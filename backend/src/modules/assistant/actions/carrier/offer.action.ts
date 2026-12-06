import { inr } from '../../../../utils/format.utils';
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

/** Accept the offer at the contract rate (carrier spec C2): awards the load; the amount is never taken from the chat. */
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
    return {
      payload: { tripId: trip.id, number: trip.number },
      lines: offerLines(state),
      offerSnapshot: stateSignature(state),
    };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.answer);
    const after = await acceptOfferTx(tx, String(payload.tripId), ctx.companyId, ctx.user.id);
    return {
      afterCommit: after,
      result: resultFor({ id: String(payload.tripId), number: String(payload.number) }, `Accepted ${payload.number}`),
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
