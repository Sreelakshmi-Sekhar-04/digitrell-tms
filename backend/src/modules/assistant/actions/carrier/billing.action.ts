import { prisma } from '../../../../lib/prisma';
import { badRequest, notFound } from '../../../../errors/http-error';
import { inr, isoDate } from '../../../../utils/format.utils';
import { toNumber } from '../../../../utils/number.utils';
import {
  assertSendable,
  checkReminder,
  decideInvoiceApprovalTx,
  draftFor,
  pendingInvoiceApprovals,
  remindPaymentTx,
  sendInvoiceTx,
} from '../../../carrier/execution/invoice.service';
import type { ActionDefinition, ToolContext } from '../../assistant.types';
import { str } from '../../tools/booking.tools';
import {
  ROLE,
  actorOf,
  loadById,
  loadByNumber,
  loadLines,
  needRole,
  resultFor,
  staleLoad,
  stateSignature,
  wrongState,
} from './carrier.shared';

const NUMBER = { type: 'string', description: 'Shipment number, e.g. SH-1042' };

const detentionArg = (v: unknown) => {
  const n = Number(str(v) || 0);
  if (!Number.isFinite(n) || n < 0) throw badRequest('detention must be an amount in rupees, 0 or more.');
  return n;
};

/** The invoice as the draft on the load page computes it: the amounts are fixed rules, never typed in chat. */
async function currentDraft(ctx: ToolContext, tripId: string, detention: number) {
  const now = await loadById(ctx, tripId);
  if (!now) throw notFound('That shipment no longer exists.');
  const draft = await draftFor(now.trip, ctx.companyId, detention);
  return { ...now, draft };
}

const draftSignature = (d: { total: number; blocked: unknown } | null) =>
  d ? `${d.total}|${d.blocked ? 'blocked' : 'ok'}` : 'none';

/** Send the invoice (carrier spec step 19): award plus detention minus accepted claims. Above the limit a non-owner sends it to the owner. */
export const sendInvoiceAction: ActionDefinition = {
  kind: 'SEND_INVOICE',
  title: 'Send invoice',
  confirmLabel: 'Send invoice',
  danger: true,
  tool: {
    name: 'prepare_send_invoice',
    label: 'Preparing the invoice',
    description:
      'Prepare sending the invoice for a shipment whose POD was accepted (or whose invoice was queried). Amounts are computed by the app: only the optional detention charge in rupees can be given. Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: {
        number: NUMBER,
        detention: { type: 'number', description: 'Detention charge in rupees, optional' },
      },
      required: ['number'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.bill);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine) throw wrongState(`${trip.number} is not assigned to your company.`);
    const detention = detentionArg(args.detention);
    const d = await draftFor(trip, ctx.companyId, detention);
    assertSendable(trip, d);
    const lines = [
      ...loadLines(state),
      { label: 'Freight', value: inr(d.freight) },
      { label: 'Detention', value: inr(d.detention) },
      { label: 'Accepted claims deducted', value: inr(d.claimDeduction) },
      { label: 'Invoice total', value: inr(d.total) },
      { label: 'Due date', value: isoDate(new Date(d.dueDate)) ?? '' },
      { label: 'GST', value: d.gst.text },
    ];
    if (d.overLimit && !ctx.user.roles.includes('OWNER'))
      lines.push({ label: 'Approval', value: 'Above your invoice limit: goes to the owner for approval first' });
    return {
      payload: { tripId: trip.id, number: trip.number, detention },
      lines,
      offerSnapshot: `${stateSignature(state)}|${draftSignature(d)}`,
    };
  },
  async stale(ctx, payload, snapshot) {
    const now = await currentDraft(ctx, String(payload.tripId), Number(payload.detention ?? 0)).catch(() => null);
    return !now || `${stateSignature(now.state)}|${draftSignature(now.draft)}` !== snapshot;
  },
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.bill);
    const r = await sendInvoiceTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx), {
      detention: Number(payload.detention ?? 0),
    });
    const message = r.sent
      ? `Invoice ${r.number} sent for ${payload.number}`
      : `Invoice for ${payload.number} sent to the owner for approval`;
    return {
      afterCommit: r.after,
      result: resultFor({ id: String(payload.tripId), number: String(payload.number) }, message),
    };
  },
};

/** Remind the shipper about an invoice that is past its due date (at most one a day). */
export const sendInvoiceReminderAction: ActionDefinition = {
  kind: 'SEND_INVOICE_REMINDER',
  title: 'Payment reminder',
  confirmLabel: 'Send reminder',
  danger: true,
  tool: {
    name: 'prepare_send_invoice_reminder',
    label: 'Preparing the reminder',
    description:
      'Prepare a payment reminder to the shipper for an invoice that is past its due date. Changes nothing: the user must press Confirm on the card.',
    parameters: { type: 'object', properties: { number: NUMBER }, required: ['number'] },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.bill);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine) throw wrongState(`${trip.number} is not assigned to your company.`);
    const { inv } = await checkReminder(trip.id, ctx.companyId);
    return {
      payload: { tripId: trip.id, number: trip.number },
      lines: [
        ...loadLines(state),
        { label: 'Invoice', value: inv.number },
        { label: 'Amount', value: inr(toNumber(inv.total)!) },
        { label: 'Was due', value: isoDate(inv.dueDate) ?? '' },
      ],
      offerSnapshot: stateSignature(state),
    };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.bill);
    const after = await remindPaymentTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx));
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `Payment reminder sent for ${payload.number}`,
      ),
    };
  },
};

/** The invoice waiting for the owner on a load, by load number. */
async function pendingFor(ctx: ToolContext, raw: unknown) {
  needRole(ctx, ROLE.owner);
  const number = str(raw);
  if (!number) throw badRequest('Ask the user for the shipment number.');
  const item = (await pendingInvoiceApprovals(ctx.companyId)).find((a) => a.ref.toLowerCase() === number.toLowerCase());
  if (!item) throw notFound(`No invoice waiting for approval on ${number}.`);
  if (item.tripId) ctx.trips?.set(item.ref, item.tripId);
  return item;
}

const approvalSignature = (a: { id: string; amount: number }) => `${a.id}|${a.amount}`;
const stillPending = async (ctx: ToolContext, payload: Record<string, unknown>, snapshot?: string) => {
  const a = await prisma.approval.findFirst({
    where: { id: String(payload.approvalId), companyId: ctx.companyId, status: 'PENDING' },
  });
  const total = (a?.payload as { total?: number } | null)?.total ?? 0;
  return !a || `${a.id}|${total}` !== snapshot;
};

const approvalLines = (a: Awaited<ReturnType<typeof pendingFor>>) => [
  { label: 'Shipment', value: a.ref },
  { label: 'Invoice', value: a.summary },
  { label: 'Why it is waiting', value: a.reason },
];

/** Owner approves an invoice above the limit: it goes out to the shipper. */
export const approveInvoiceAction: ActionDefinition = {
  kind: 'APPROVE_CARRIER_INVOICE',
  title: 'Approve invoice',
  confirmLabel: 'Approve and send',
  danger: true,
  tool: {
    name: 'prepare_approve_carrier_invoice',
    label: 'Preparing the approval',
    description:
      'Owner only: prepare approving the invoice waiting in approvals for a load (it is then sent to the shipper). Changes nothing: the user must press Confirm on the card.',
    parameters: { type: 'object', properties: { number: NUMBER }, required: ['number'] },
  },
  async prepare(ctx, args) {
    const a = await pendingFor(ctx, args.number);
    return {
      payload: { approvalId: a.id, tripId: a.tripId, number: a.ref },
      lines: approvalLines(a),
      offerSnapshot: approvalSignature(a),
    };
  },
  stale: (ctx, payload, snapshot) => stillPending(ctx, payload, snapshot),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.owner);
    const r = await decideInvoiceApprovalTx(tx, String(payload.approvalId), ctx.companyId, actorOf(ctx), true, null);
    return {
      afterCommit: r.after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `Invoice ${r.number ?? ''} approved and sent for ${payload.number}`.replace('  ', ' '),
      ),
    };
  },
};

/** Owner rejects an invoice above the limit with a reason; the draft goes back to whoever prepared it. */
export const rejectInvoiceAction: ActionDefinition = {
  kind: 'REJECT_CARRIER_INVOICE',
  title: 'Reject invoice',
  confirmLabel: 'Reject invoice',
  danger: true,
  tool: {
    name: 'prepare_reject_carrier_invoice',
    label: 'Preparing the rejection',
    description:
      'Owner only: prepare rejecting the invoice waiting in approvals for a load. A reason is required. Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: { number: NUMBER, reason: { type: 'string', description: 'Why, up to 200 characters' } },
      required: ['number', 'reason'],
    },
  },
  async prepare(ctx, args) {
    const a = await pendingFor(ctx, args.number);
    const reason = str(args.reason).slice(0, 200);
    if (!reason)
      throw badRequest('Say why, so the sender can fix it: ask the user for a reason.', {
        reason: 'Say why you are rejecting it.',
      });
    return {
      payload: { approvalId: a.id, tripId: a.tripId, number: a.ref, reason },
      lines: [...approvalLines(a), { label: 'Reason', value: reason }],
      offerSnapshot: approvalSignature(a),
    };
  },
  stale: (ctx, payload, snapshot) => stillPending(ctx, payload, snapshot),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.owner);
    const r = await decideInvoiceApprovalTx(
      tx,
      String(payload.approvalId),
      ctx.companyId,
      actorOf(ctx),
      false,
      str(payload.reason),
    );
    return {
      afterCommit: r.after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `Invoice for ${payload.number} rejected`,
      ),
    };
  },
};
