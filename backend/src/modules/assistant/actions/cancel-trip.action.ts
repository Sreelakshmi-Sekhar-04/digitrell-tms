import { prisma } from '../../../lib/prisma';
import { cancelPreview, cancelTripTx, liveEwbs, CANCEL_REASONS, CANCEL_REASON_LABEL } from '../../trips/exception.service';
import { parseCancel } from '../../trips/trip.validation';
import type { ActionDefinition, SummaryLine } from '../assistant.types';
import {
  actorOf,
  given,
  staleWhen,
  tripFor,
  tripLines,
  tripOfPayload,
  tripPayload,
  tripResult,
  TRIP_PROP,
} from './shipper.helpers';

const STATUS_LABEL = (s: string) => s.toLowerCase().replace(/_/g, ' ');

/** Shipper: cancel a trip (the Cancel trip dialog). The same stage and role rules, shown before anything happens. */
export const cancelTripAction: ActionDefinition = {
  kind: 'CANCEL_TRIP',
  title: 'Cancel shipment',
  confirmLabel: 'Cancel shipment',
  danger: true,
  tool: {
    name: 'prepare_cancel_trip',
    label: 'Preparing the cancellation',
    description:
      'Prepare cancelling a shipment. A reason is required: ask the user which applies, and for OTHER also ask what it is (note). Cancels nothing until the user presses Confirm; it cannot be undone.',
    parameters: {
      type: 'object',
      properties: {
        trip: TRIP_PROP,
        reason: {
          type: 'string',
          enum: [...CANCEL_REASONS],
          description: 'Why: ' + CANCEL_REASONS.map((r) => `${r} = ${CANCEL_REASON_LABEL[r]}`).join('; '),
        },
        note: { type: 'string', description: 'Required for OTHER; optional detail otherwise' },
      },
      required: ['trip', 'reason'],
    },
  },
  async prepare(ctx, args) {
    const { reason, note } = parseCancel(given(args, ['reason', 'note']));
    const trip = await tripFor(ctx, args.trip);
    const rules = cancelPreview(trip, ctx.user.role, await liveEwbs(prisma, trip.id));
    if (!rules.allowed) return { prepared: false, error: rules.reason! };
    const lines: SummaryLine[] = [
      ...tripLines(trip),
      { label: 'Status now', value: STATUS_LABEL(trip.status) },
      { label: 'Reason', value: `${CANCEL_REASON_LABEL[reason]}${note ? `: ${note}` : ''}` },
      ...rules.consequences.map((c) => ({ label: 'What happens', value: c })),
    ];
    return {
      payload: { ...tripPayload(trip), reason, note },
      lines,
      offerSnapshot: `${trip.status}|${trip.carrierId ?? ''}`,
    };
  },
  stale: staleWhen(async (ctx, p, db) => {
    const t = await tripOfPayload(ctx, p, db);
    return `${t.status}|${t.carrierId ?? ''}`;
  }),
  async confirm(tx, ctx, p) {
    const trip = await tripOfPayload(ctx, p);
    const after = await cancelTripTx(
      tx,
      trip.id,
      ctx.companyId,
      actorOf(ctx),
      String(p.reason),
      (p.note as string | null) ?? null,
    );
    return { result: tripResult(trip, `Cancelled ${trip.number}`), afterCommit: after };
  },
};
