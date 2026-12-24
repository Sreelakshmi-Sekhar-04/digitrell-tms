import { prisma } from '../../../lib/prisma';
import { toNumber } from '../../../utils/number.utils';
import { awardQuoteTx } from '../../tender/tender.service';
import type { ActionDefinition, ToolContext } from '../assistant.types';
import { actorOf, inr, staleWhen, trial, tripFor, tripLines, tripOfPayload, tripPayload, tripResult, TRIP_PROP, text } from './shipper.helpers';

/** Words that ask the assistant to choose; it never does. */
const PICK_FOR_ME = /^(cheapest|lowest|best|any|anyone|whichever|first|top|recommended)\b/i;

const snapshotOf = (q: { id: string; status: string; amount: unknown }, limit: unknown) =>
  `${q.id}|${q.status}|${toNumber(q.amount as never)}|limit:${toNumber(limit as never)}`;
const limitOf = async (userId: string) => (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { approvalLimit: true } })).approvalLimit;

/**
 * Shipper: award one carrier's quote on a Broadcast shipment. The user must name the carrier; the assistant never
 * picks the winner. Same service as the Award button: within the user's approval limit it awards now, above it
 * the award goes to an approver.
 */
export const awardQuoteAction: ActionDefinition = {
  kind: 'AWARD_QUOTE',
  title: 'Award a quote',
  confirmLabel: 'Award',
  tool: {
    name: 'prepare_award_quote',
    label: 'Preparing the award',
    description:
      'Prepare awarding a Broadcast shipment to the carrier the USER NAMED. Never choose a carrier yourself and never use cheapest, best or lowest as the name: if the user has not named a carrier, show list_quotes and ask which one. Awards nothing until the user presses Confirm; above their approval limit it goes to an approver instead.',
    parameters: {
      type: 'object',
      properties: {
        trip: TRIP_PROP,
        carrier: { type: 'string', description: 'The carrier name exactly as the user said it' },
        reason: { type: 'string', description: 'Optional, up to 200 characters, for the audit trail' },
      },
      required: ['trip', 'carrier'],
    },
  },

  async prepare(ctx, args) {
    const trip = await tripFor(ctx, args.trip);
    const name = text(args.carrier);
    const quoted = trip.quotes.filter((q) => q.status === 'QUOTED' && q.amount != null);
    const options = quoted.map((q) => ({ carrier: q.carrier.name, amount: toNumber(q.amount) }));
    if (trip.sourcingMode !== 'BROADCAST') return { prepared: false, error: 'Only a Broadcast shipment has quotes to award. A Contract shipment is awarded to the first carrier that accepts.' };
    if (!name || PICK_FOR_ME.test(name))
      return { prepared: false, problems: [{ problem: 'Ask the user which carrier to award. You may not choose for them.', options }] };
    // The name must come from the user, not from the model's own pick.
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const said = name.length >= 3 && ctx.lastUserText !== undefined && new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, 'iu').test(ctx.lastUserText);
    if (!said)
      return { prepared: false, problems: [{ problem: `The user has not named "${name}". Ask which carrier to award.`, options }] };
    const hits = quoted.filter((q) => q.carrier.name.toLowerCase().includes(name.toLowerCase()));
    if (hits.length !== 1)
      return {
        prepared: false,
        problems: [{ problem: hits.length ? 'Several quotes match; ask which carrier.' : `No open quote from "${name}" on ${trip.number}.`, options }],
      };
    const q = hits[0];
    // The service's own refusals (a lapsed quote, an award already waiting, a closed shipment) come out here, before any card.
    const r = await trial((db) => awardQuoteTx(db, trip.id, ctx.companyId, actorOf(ctx), q.id, text(args.reason)));
    const amount = toNumber(q.amount)!;
    return {
      payload: { ...tripPayload(trip), quoteId: q.id, reason: text(args.reason) ?? null },
      lines: [
        ...tripLines(trip),
        { label: 'Award to', value: q.carrier.name },
        { label: 'Amount', value: inr(amount) },
        {
          label: 'What happens',
          value: r.pending
            ? 'This is above your approval limit: it goes to an approver and the shipment stays open until they decide.'
            : 'The carrier is awarded now and the other carriers are told.',
        },
      ],
      offerSnapshot: snapshotOf(q, await limitOf(ctx.user.id)),
    };
  },

  stale: staleWhen(async (ctx: ToolContext, p, db) => {
    const t = await tripOfPayload(ctx, p, db);
    const q = t.quotes.find((x) => x.id === p.quoteId);
    return q ? snapshotOf(q, await limitOf(ctx.user.id)) : 'gone';
  }),

  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p, tx);
    const r = await awardQuoteTx(tx, trip.id, ctx.companyId, actorOf(ctx), String(p.quoteId), (p.reason as string | null) ?? null);
    return {
      result: tripResult(
        trip,
        r.pending
          ? `Sent the award of ${trip.number} to ${r.carrier} at ${inr(r.amount)} for approval`
          : `Awarded ${trip.number} to ${r.carrier} at ${inr(r.amount)}`,
      ),
      afterCommit: r.after,
    };
  },
};
