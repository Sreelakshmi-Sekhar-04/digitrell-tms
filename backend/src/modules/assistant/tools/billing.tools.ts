import { getTripDetail } from '../../trips/trip.service';
import { redact } from '../assistant.redact';
import type { Tool, ToolContext } from '../assistant.types';
import { peopleNames, tripIdByNumber } from './tool.helpers';

const NUMBER_ARG = {
  type: 'object',
  properties: { number: { type: 'string', description: 'Shipment number as shown in the app, e.g. SH-1042' } },
  required: ['number'],
};

async function detailOf(ctx: ToolContext, args: Record<string, unknown>) {
  const id = await tripIdByNumber(ctx.companyId, args.number);
  const trip = (await getTripDetail(ctx.companyId, ctx.user.role, id)).trip;
  ctx.trips?.set(trip.number, trip.id);
  return {
    trip,
    names: await peopleNames(
      ctx.companyId,
      trip.quotes.map((q) => q.carrierId),
    ),
  };
}

/** Read-only looks at billing: what an invoice or a claim shows on the trip screen, without ids. */
export const BILLING_TOOLS: Tool[] = [
  {
    spec: {
      name: 'get_invoice',
      description:
        "The carrier's current invoice for one shipment: number, status, freight, detention, claim deduction, total, due date, the billing checks, and whether the proof of delivery rule allows approving and paying.",
      parameters: NUMBER_ARG,
    },
    label: 'Fetching the invoice',
    async run(ctx, args) {
      const { trip, names } = await detailOf(ctx, args);
      const inv = trip.invoice;
      if (!inv) return { trip: trip.number, invoice: null, note: 'No invoice has been raised for this shipment yet.' };
      return {
        trip: trip.number,
        carrier: trip.carrier,
        invoice: {
          number: inv.number,
          status: inv.status,
          freight: inv.freight,
          detention: inv.detention,
          claimDeduction: inv.claimDeduction,
          total: inv.total,
          dueDate: inv.dueDate,
          queryReason: redact(inv.queryReason, names),
          paidAt: inv.paidAt,
          paymentMode: inv.paymentMode,
          checks: inv.checks.map((c) => ({ check: c.label, ok: c.ok, detail: c.detail })),
          waitingForApproval: inv.needsApproval,
          aboveYourCompanyPaymentThreshold: inv.aboveThreshold,
        },
        podRule: { accepted: trip.pod.accepted, hardCopyReceived: trip.pod.hardCopy, readyToPay: trip.pod.readyToPay },
      };
    },
  },
  {
    spec: {
      name: 'list_claims',
      description: 'The damage or shortage claims raised on one shipment: number, type, quantity, value, status.',
      parameters: NUMBER_ARG,
    },
    label: 'Fetching claims',
    async run(ctx, args) {
      const { trip, names } = await detailOf(ctx, args);
      return {
        trip: trip.number,
        claims: trip.claims.map((c) => ({
          number: c.number,
          type: c.kind,
          qty: c.qty,
          unitValue: c.unitValue,
          amount: c.amount,
          status: c.status,
          description: redact(c.description, names),
          carrierNote: redact(c.carrierNote, names),
        })),
      };
    },
  },
];
