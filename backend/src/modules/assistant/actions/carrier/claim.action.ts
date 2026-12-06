import { prisma } from '../../../../lib/prisma';
import { badRequest, notFound } from '../../../../errors/http-error';
import { inr } from '../../../../utils/format.utils';
import { toNumber } from '../../../../utils/number.utils';
import { respondClaimTx } from '../../../carrier/execution/on-road.service';
import type { ActionDefinition } from '../../assistant.types';
import { redact } from '../../assistant.redact';
import { str } from '../../tools/booking.tools';
import { ROLE, actorOf, carrierPeopleNames, needRole, resultFor, wrongState } from './carrier.shared';

/** The claim's current look, for the snapshot: an answer or a withdrawal after the card was shown makes it stale. */
const claimSignature = (c: { status: string; amount: unknown }) => `${c.status}|${toNumber(c.amount as never)}`;

/** Answer a claim the shipper raised: accept (the amount comes off the invoice) or dispute with a note (carrier spec step 18). */
export const respondClaimAction: ActionDefinition = {
  kind: 'RESPOND_CLAIM',
  title: 'Answer claim',
  confirmLabel: 'Send answer',
  danger: true,
  tool: {
    name: 'prepare_respond_claim',
    label: 'Preparing the claim answer',
    description:
      'Prepare accepting or disputing a claim the shipper raised, by claim number (e.g. CL-0012) from list_claims. A dispute needs a note saying why. Changes nothing: the user must press Confirm on the card. Accepting deducts the amount from the invoice.',
    parameters: {
      type: 'object',
      properties: {
        claim: { type: 'string', description: 'Claim number, e.g. CL-0012' },
        accept: { type: 'boolean', description: 'true to accept, false to dispute' },
        note: { type: 'string', description: 'Reason, required when disputing; up to 200 characters' },
      },
      required: ['claim', 'accept'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.run);
    const number = str(args.claim);
    if (!number) throw badRequest('Ask the user for the claim number.');
    const claim = await prisma.claim.findFirst({
      where: { number: { equals: number, mode: 'insensitive' }, trip: { carrierId: ctx.companyId } },
      include: { trip: { select: { id: true, number: true } } },
    });
    if (!claim) throw notFound(`No claim ${number} found for your company.`);
    if (claim.status !== 'RAISED') throw wrongState(`${claim.number} was already answered or withdrawn.`);
    if (typeof args.accept !== 'boolean') throw badRequest('Ask whether to accept or dispute the claim.');
    const accept = args.accept;
    const note = str(args.note).slice(0, 200);
    if (!accept && !note)
      throw badRequest('Say why you dispute it: ask the user for a note.', {
        note: 'A reason is required to dispute.',
      });
    ctx.trips?.set(claim.trip.number, claim.trip.id);
    const names = await carrierPeopleNames(ctx.companyId);
    const lines = [
      { label: 'Claim', value: `${claim.number} on ${claim.trip.number}` },
      { label: 'Kind', value: `${claim.kind === 'DAMAGE' ? 'Damage' : 'Shortage'}, ${claim.qty} units` },
      { label: 'Amount', value: inr(toNumber(claim.amount)!) },
      { label: 'Shipper says', value: redact(claim.description, names) ?? '' },
      { label: 'Your answer', value: accept ? 'Accept: the amount is deducted from your invoice' : 'Dispute' },
    ];
    if (note) lines.push({ label: 'Note', value: note });
    return {
      payload: {
        claimId: claim.id,
        tripId: claim.trip.id,
        number: claim.number,
        tripNumber: claim.trip.number,
        accept,
        note,
      },
      lines,
      offerSnapshot: claimSignature(claim),
    };
  },
  async stale(_ctx, payload, snapshot) {
    const c = await prisma.claim.findUnique({ where: { id: String(payload.claimId) } });
    return !c || claimSignature(c) !== snapshot;
  },
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const after = await respondClaimTx(
      tx,
      String(payload.claimId),
      ctx.companyId,
      actorOf(ctx),
      payload.accept === true,
      str(payload.note) || null,
    );
    const verb = payload.accept === true ? 'Accepted' : 'Disputed';
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.tripNumber) },
        `${verb} claim ${payload.number}`,
      ),
    };
  },
};
