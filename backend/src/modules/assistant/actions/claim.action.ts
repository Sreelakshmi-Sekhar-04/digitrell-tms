import { HttpError } from '../../../errors/http-error';
import { prisma } from '../../../lib/prisma';
import { toNumber } from '../../../utils/number.utils';
import { assertClaimStage, raiseClaimTx, withdrawClaimTx } from '../../billing/billing.service';
import { parseClaim } from '../../trips/trip.validation';
import type { ActionDefinition } from '../assistant.types';
import {
  actorOf,
  given,
  inr,
  staleWhen,
  trial,
  tripFor,
  tripLines,
  tripOfPayload,
  tripPayload,
  tripResult,
  TRIP_PROP,
} from './shipper.helpers';

const KIND_LABEL: Record<string, string> = { DAMAGE: 'Damage', SHORTAGE: 'Shortage' };

/** Shipper: raise a damage or shortage claim against the carrier (the Raise claim form). */
export const raiseClaimAction: ActionDefinition = {
  kind: 'RAISE_CLAIM',
  title: 'Raise a claim',
  confirmLabel: 'Raise claim',
  tool: {
    name: 'prepare_raise_claim',
    label: 'Preparing the claim',
    description:
      'Prepare a damage or shortage claim on a delivered shipment, before it is invoiced. Needed: type, number of units, value of one unit in rupees, and what is wrong. Raises nothing until the user presses Confirm; the carrier then accepts or disputes it.',
    parameters: {
      type: 'object',
      properties: {
        trip: TRIP_PROP,
        kind: { type: 'string', enum: ['DAMAGE', 'SHORTAGE'] },
        qty: { type: 'number', description: 'Number of units damaged or short' },
        unitValue: { type: 'number', description: 'Value of one unit in rupees' },
        description: { type: 'string', description: 'What is wrong, up to 200 characters' },
      },
      required: ['trip', 'kind', 'qty', 'unitValue', 'description'],
    },
  },
  async prepare(ctx, args) {
    const claim = parseClaim(given(args, ['kind', 'qty', 'unitValue', 'description']));
    const trip = await tripFor(ctx, args.trip);
    assertClaimStage(trip); // the stage rule only: a dry run would use up a claim number
    const total = Math.round(claim.qty * claim.unitValue * 100) / 100;
    return {
      payload: { ...tripPayload(trip), claim },
      lines: [
        ...tripLines(trip),
        { label: 'Type', value: KIND_LABEL[claim.kind] },
        { label: 'Quantity', value: `${claim.qty} unit${claim.qty === 1 ? '' : 's'}` },
        { label: 'Value of one unit', value: inr(claim.unitValue) },
        { label: 'Claim total', value: inr(total) },
        { label: 'What is wrong', value: claim.description },
        { label: 'What happens', value: 'The carrier is told and can accept or dispute the claim before invoicing.' },
      ],
      offerSnapshot: trip.status,
    };
  },
  stale: staleWhen(async (ctx, p, db) => (await tripOfPayload(ctx, p, db)).status),
  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p);
    const r = await raiseClaimTx(
      tx,
      trip.id,
      ctx.companyId,
      actorOf(ctx),
      p.claim as Parameters<typeof raiseClaimTx>[4],
    );
    return {
      result: {
        ...tripResult(trip, `Raised ${r.claim.number} on ${trip.number} for ${inr(toNumber(r.claim.amount)!)}`),
        claimNumber: r.claim.number,
      },
      afterCommit: r.after,
    };
  },
};

/** Shipper: withdraw a claim that is not yet accepted by the carrier. */
export const withdrawClaimAction: ActionDefinition = {
  kind: 'WITHDRAW_CLAIM',
  title: 'Withdraw a claim',
  confirmLabel: 'Withdraw claim',
  tool: {
    name: 'prepare_withdraw_claim',
    label: 'Preparing to withdraw the claim',
    description:
      'Prepare withdrawing a claim by its number (see list_claims). An accepted claim cannot be withdrawn. Withdraws nothing until the user presses Confirm.',
    parameters: {
      type: 'object',
      properties: { claim: { type: 'string', description: 'Claim number, e.g. CL-12' } },
      required: ['claim'],
    },
  },
  async prepare(ctx, args) {
    const number = typeof args.claim === 'string' ? args.claim.trim() : '';
    if (!number) return { prepared: false, error: 'Ask the user which claim (its number).' };
    const claim = await prisma.claim.findFirst({
      where: { number: { equals: number, mode: 'insensitive' }, trip: { shipperId: ctx.companyId } },
      include: { trip: { include: { carrier: { select: { name: true } } } } },
    });
    if (!claim) throw new HttpError(404, 'NOT_FOUND', `No claim ${number} in your company.`);
    await trial((db) => withdrawClaimTx(db, claim.id, ctx.companyId, actorOf(ctx)));
    ctx.trips?.set(claim.trip.number, claim.trip.id);
    return {
      payload: { claimId: claim.id, tripId: claim.trip.id, tripNumber: claim.trip.number },
      lines: [
        { label: 'Claim', value: `${claim.number} on ${claim.trip.number}` },
        ...(claim.trip.carrier ? [{ label: 'Carrier', value: claim.trip.carrier.name }] : []),
        { label: 'Type', value: KIND_LABEL[claim.kind] ?? claim.kind },
        { label: 'Amount', value: inr(toNumber(claim.amount)!) },
        { label: 'Status now', value: claim.status.toLowerCase().replace(/_/g, ' ') },
      ],
      offerSnapshot: claim.status,
    };
  },
  stale: staleWhen(async (ctx, p, db) => {
    const c = await (db ?? prisma).claim.findFirst({
      where: { id: String(p.claimId), trip: { shipperId: ctx.companyId } },
    });
    return c?.status ?? 'gone';
  }),
  async confirm(tx, ctx, p) {
    const after = await withdrawClaimTx(tx, String(p.claimId), ctx.companyId, actorOf(ctx));
    const trip = await tripOfPayload(ctx, p);
    return { result: tripResult(trip, `Withdrew the claim on ${trip.number}`), afterCommit: after };
  },
};
