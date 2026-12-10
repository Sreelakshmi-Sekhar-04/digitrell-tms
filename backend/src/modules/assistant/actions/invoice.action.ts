import { HttpError } from '../../../errors/http-error';
import { toNumber } from '../../../utils/number.utils';
import {
  approveInvoiceTx,
  currentInvoice,
  invoiceChecks,
  payInvoiceTx,
  queryInvoiceTx,
} from '../../billing/billing.service';
import type { TripFull } from '../../tender/tender.service';
import { parseInvoiceQuery, parsePayment } from '../../trips/trip.validation';
import type { Db } from '../../trips/trip.tx';
import type { ActionDefinition, SummaryLine, ToolContext } from '../assistant.types';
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

const ONLY_TRIP = { type: 'object', properties: { trip: TRIP_PROP }, required: ['trip'] };

function invoiceOf(trip: TripFull) {
  const inv = currentInvoice(trip);
  if (!inv) throw new HttpError(409, 'WRONG_STATE', 'There is no invoice on this shipment yet.');
  return inv;
}
/** What the user saw: which invoice, where it stands and what it totals. A re-raised invoice or a new total makes the card stale. */
const snapshotOf = (trip: TripFull) => {
  const inv = invoiceOf(trip);
  return `${inv.id}|${inv.status}|${toNumber(inv.total)}`;
};
const staleInvoice = staleWhen(async (ctx, p, db) => snapshotOf(await tripOfPayload(ctx, p, db)));

/** The invoice on the card, as the trip has it now (read through the confirm transaction). Another invoice is a stale card. */
async function cardInvoice(ctx: ToolContext, p: Record<string, unknown>, db: Db) {
  const trip = await tripOfPayload(ctx, p, db);
  const inv = invoiceOf(trip);
  if (inv.id !== p.invoiceId)
    throw new HttpError(
      409,
      'ACTION_STALE',
      'The invoice changed since it was prepared; ask the assistant to prepare it again.',
    );
  return { trip, inv };
}

/** The invoice as the approval screen shows it: the amounts and every billing check that did not pass. */
function invoiceLines(trip: TripFull): SummaryLine[] {
  const inv = invoiceOf(trip);
  const lines: SummaryLine[] = [
    ...tripLines(trip),
    { label: 'Invoice', value: inv.number },
    { label: 'Freight', value: inr(toNumber(inv.freight)!) },
  ];
  if (toNumber(inv.detention)) lines.push({ label: 'Detention', value: inr(toNumber(inv.detention)!) });
  if (toNumber(inv.claimDeduction))
    lines.push({ label: 'Claim deduction', value: `− ${inr(toNumber(inv.claimDeduction)!)}` });
  lines.push({ label: 'Invoice total', value: inr(toNumber(inv.total)!) });
  const failed = invoiceChecks(trip, inv).filter((c) => !c.ok);
  if (failed.length) for (const c of failed) lines.push({ label: `Check: ${c.label}`, value: c.detail });
  else lines.push({ label: 'Checks', value: 'All passed' });
  return lines;
}

/** Shipper: approve the carrier's invoice for payment. Your approval limit is the service's rule. */
export const approveInvoiceAction: ActionDefinition = {
  kind: 'APPROVE_INVOICE',
  title: 'Approve invoice',
  confirmLabel: 'Approve invoice',
  tool: {
    name: 'prepare_approve_invoice',
    label: 'Preparing the invoice approval',
    description:
      "Prepare approving a shipment's invoice for payment. Look at get_invoice first. Your role and approval limit are checked. Approves nothing until the user presses Confirm.",
    parameters: ONLY_TRIP,
  },
  async prepare(ctx, args) {
    const trip = await tripFor(ctx, args.trip);
    await trial((db) => approveInvoiceTx(db, trip.id, ctx.companyId, actorOf(ctx)));
    return {
      payload: { ...tripPayload(trip), invoiceId: invoiceOf(trip).id },
      lines: invoiceLines(trip),
      offerSnapshot: snapshotOf(trip),
    };
  },
  stale: staleInvoice,
  async confirm(tx, ctx, p) {
    const { trip, inv } = await cardInvoice(ctx, p, tx);
    const after = await approveInvoiceTx(tx, trip.id, ctx.companyId, actorOf(ctx));
    return {
      result: tripResult(trip, `Approved invoice ${inv.number} (${inr(toNumber(inv.total)!)}) for ${trip.number}`),
      afterCommit: after,
    };
  },
};

/** Shipper: send an invoice back to the carrier with the reason (the Query button). */
export const queryInvoiceAction: ActionDefinition = {
  kind: 'QUERY_INVOICE',
  title: 'Query invoice',
  confirmLabel: 'Send query',
  tool: {
    name: 'prepare_query_invoice',
    label: 'Preparing the invoice query',
    description:
      "Prepare querying a shipment's invoice back to the carrier. A reason is required: ask the user what is wrong with it. Sends nothing until the user presses Confirm.",
    parameters: {
      type: 'object',
      properties: { trip: TRIP_PROP, reason: { type: 'string', description: 'What is wrong, up to 200 characters' } },
      required: ['trip', 'reason'],
    },
  },
  async prepare(ctx, args) {
    const reason = parseInvoiceQuery({ reason: args.reason });
    const trip = await tripFor(ctx, args.trip);
    await trial((db) => queryInvoiceTx(db, trip.id, ctx.companyId, actorOf(ctx), reason));
    return {
      payload: { ...tripPayload(trip), invoiceId: invoiceOf(trip).id, reason },
      lines: [...invoiceLines(trip), { label: 'Your query', value: reason }],
      offerSnapshot: snapshotOf(trip),
    };
  },
  stale: staleInvoice,
  async confirm(tx, ctx, p) {
    const { trip, inv } = await cardInvoice(ctx, p, tx);
    const after = await queryInvoiceTx(tx, trip.id, ctx.companyId, actorOf(ctx), String(p.reason));
    return { result: tripResult(trip, `Queried invoice ${inv.number} on ${trip.number}`), afterCommit: after };
  },
};

/** Shipper: record that the approved invoice was paid, by UPI or bank transfer, with the reference. Closes the trip. */
export const recordPaymentAction: ActionDefinition = {
  kind: 'RECORD_PAYMENT',
  title: 'Record payment',
  confirmLabel: 'Record payment',
  danger: true,
  tool: {
    name: 'prepare_record_payment',
    label: 'Preparing the payment record',
    description:
      'Prepare recording the payment of an approved invoice. Needed: mode (UPI or BANK) and the UPI or bank reference the user paid with. This app does not move money: it records the payment and closes the shipment. Records nothing until the user presses Confirm. Your approval limit is checked.',
    parameters: {
      type: 'object',
      properties: {
        trip: TRIP_PROP,
        mode: { type: 'string', enum: ['UPI', 'BANK'] },
        reference: { type: 'string', description: 'UPI or bank transaction reference, up to 40 characters' },
        amount: {
          type: 'number',
          description: 'Optional: the amount the user says they paid, to check against the invoice',
        },
      },
      required: ['trip', 'mode', 'reference'],
    },
  },
  async prepare(ctx, args) {
    const { mode, reference } = parsePayment(given(args, ['mode', 'reference']));
    const trip = await tripFor(ctx, args.trip);
    await trial((db) => payInvoiceTx(db, trip.id, ctx.companyId, actorOf(ctx), mode, reference));
    const total = toNumber(invoiceOf(trip).total)!;
    if (typeof args.amount === 'number' && Math.abs(args.amount - total) > 0.005)
      return {
        prepared: false,
        error: `The invoice total is ${inr(total)}, not ${inr(args.amount)}. Payments are recorded for the full invoice; check the amount with the user.`,
      };
    return {
      payload: { ...tripPayload(trip), invoiceId: invoiceOf(trip).id, mode, reference },
      lines: [
        ...invoiceLines(trip),
        { label: 'Paid by', value: mode === 'UPI' ? 'UPI' : 'Bank transfer' },
        { label: 'Reference', value: reference },
        { label: 'Amount recorded', value: inr(total) },
        { label: 'What happens', value: 'The invoice is marked paid and the shipment is closed.' },
      ],
      offerSnapshot: snapshotOf(trip),
    };
  },
  stale: staleInvoice,
  async confirm(tx, ctx, p) {
    const { trip, inv } = await cardInvoice(ctx, p, tx);
    const after = await payInvoiceTx(tx, trip.id, ctx.companyId, actorOf(ctx), String(p.mode), String(p.reference));
    return {
      result: tripResult(
        trip,
        `Recorded payment of ${inr(toNumber(inv.total)!)} for invoice ${inv.number} on ${trip.number}`,
      ),
      afterCommit: after,
    };
  },
};
