import { HttpError } from '../../../../errors/http-error';
import { prisma } from '../../../../lib/prisma';
import { issueLr, readEwayBill } from '../../../documents/lr.service';
import { recordManual } from '../../../eway/eway.service';
import type { ActionDefinition } from '../../assistant.types';
import { str } from '../../tools/booking.tools';
import { ROLE, actorOf, loadByNumber, loadLines, needRole, resultFor, staleLoad, stateSignature, wrongState } from './carrier.shared';

/** 123456789012 -> "1234 5678 9012". */
export const formatEway = (n: string) => n.replace(/(\d{4})(?=\d)/g, '$1 ');

/**
 * Issue the LR (carrier spec step 6) with the e-way bill number typed in the chat. Same rules as the load page's
 * Issue LR: truck assigned, the carrier's own LR series, optional 12-digit e-way bill. The card's one button is the
 * decision: tapping it issues the number.
 */
export const issueLrAction: ActionDefinition = {
  kind: 'ISSUE_LR',
  title: 'Issue LR',
  confirmLabel: 'Issue LR',
  tool: {
    name: 'prepare_issue_lr',
    label: 'Preparing the LR',
    description:
      'Prepare issuing the lorry receipt (LR) for a shipment that has a truck and driver assigned. ewayBill is the 12-digit e-way bill number the user typed (spaces allowed); leave it out when there is none. Changes nothing: the user must press Issue LR on the card.',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Shipment number, e.g. SH-1042' },
        ewayBill: { type: 'string', description: '12-digit e-way bill number, optional' },
      },
      required: ['number'],
    },
  },

  async prepare(ctx, args) {
    needRole(ctx, ROLE.assign);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine || state.panel !== 'assigned')
      throw wrongState(`${trip.number} is not waiting for an LR (${state.label}).`);
    // Checked before anything about the e-way bill: without a series no LR can be issued at all.
    if (!(await prisma.lrSeries.findUnique({ where: { carrierId: ctx.companyId }, select: { carrierId: true } })))
      throw new HttpError(
        409,
        'NO_LR_SERIES',
        ctx.user.roles.includes('OWNER')
          ? 'Set your LR series first in Company profile › LR series.'
          : 'The LR series is not set yet. Only an Owner can set it (Company profile › LR series), so please ask your owner.',
      );
    const eway = readEwayBill(args.ewayBill);
    if (eway.error)
      return { prepared: false, error: eway.error, fields: { ewayBill: 'An e-way bill number has 12 digits.' } };
    const lines = [
      ...loadLines(state),
      { label: 'Truck', value: trip.truckNumber ?? 'Assigned' },
      { label: 'E-way bill', value: eway.value ? formatEway(eway.value) : 'None' },
    ];
    return {
      payload: { tripId: trip.id, number: trip.number, ewayBill: eway.value },
      lines,
      offerSnapshot: stateSignature(state),
    };
  },

  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),

  async confirm(_tx, ctx, payload) {
    needRole(ctx, ROLE.assign);
    const tripId = String(payload.tripId);
    const number = String(payload.number);
    const eway = str(payload.ewayBill) || null;
    const { id, name } = actorOf(ctx);
    // A typed number is recorded as a MANUAL e-way bill (validity unknown in chat: 1 day, editable on the load page),
    // on the first invoice without an active bill. Then issueLr runs its own transaction, audit and shipper notice.
    if (eway) {
      const t = await prisma.trip.findUniqueOrThrow({
        where: { id: tripId },
        select: { goodsInvoices: { orderBy: { createdAt: 'asc' }, select: { id: true } }, ewayBills: { where: { status: { in: ['PENDING', 'ACTIVE'] } }, select: { number: true, invoiceId: true } } },
      });
      if (!t.ewayBills.some((e) => e.number === eway)) {
        const free = t.goodsInvoices.find((i) => !t.ewayBills.some((e) => e.invoiceId === i.id));
        await recordManual(tripId, ctx.companyId, { id, name }, {
          number: eway,
          validUntil: new Date(Date.now() + 24 * 3600 * 1000),
          invoiceId: free?.id ?? null,
          reason: 'Typed in the carrier chat when issuing the LR',
        });
      }
    }
    const lrNumber = await issueLr(tripId, ctx.companyId, { id, name });
    return {
      result: {
        ...resultFor({ id: tripId, number }, `LR ${lrNumber} issued for ${number}${eway ? ` · e-way bill ${formatEway(eway)}` : ''}`),
        lrNumber,
        ewayBill: eway ? formatEway(eway) : null,
        printHref: `/carrier/loads/${tripId}/lr`,
      },
    };
  },
};
