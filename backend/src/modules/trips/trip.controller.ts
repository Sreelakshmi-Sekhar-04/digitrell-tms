import { asyncHandler } from '../../utils/async-handler';
import { badRequest } from '../../errors/http-error';
import { confirmWithoutCode, resendDeliveryCode } from './delivery-code.service';
import { decideRefusal, sendDeliveryPhoto } from './delivery.service';
import { REFUSAL_DECISIONS } from '../../constants/delivery.constants';
import { Validator } from '../../validation/validator';
import { bodyOf, companyOf, userOf } from '../../utils/request.utils';
import { awardQuote, broadcastNow, loadTrip, sendAgain } from '../tender/tender.service';
import {
  acceptPod,
  approveInvoice,
  markHardCopy,
  payInvoice,
  queryInvoice,
  raiseClaim,
  withdrawClaim,
} from '../billing/billing.service';
import { lrHtml } from '../documents/lr.service';
import { sendHtml } from '../documents/html.response';
import { sendPodPhoto } from '../documents/pod-photo.service';
import { invoiceHtml } from '../documents/invoice.html';
import { cancelTrip, decideFix, editBooking, extendDeadline } from './exception.service';
import * as tripService from './trip.service';
import { roleActorOf } from './trip.utils';
import { inTxValue } from './trip.tx';
import { listReasons, recordReasonTx } from './trip-reason.service';
import { listGoodsInvoices, patchGoodsInvoice } from './goods-invoice.service';
import { listForTrip, printEwb } from '../eway/eway.query';
import {
  parseAward,
  parseBookingEdit,
  parseBroadcast,
  parseCancel,
  parseClaim,
  parseExtend,
  parseFixRejection,
  parseInvoiceQuery,
  parsePayment,
  parseTripListQuery,
} from './trip.validation';

export const list = asyncHandler(async (req, res) => {
  res.json(await tripService.listTrips(companyOf(req), parseTripListQuery(req.query)));
});

export const detail = asyncHandler(async (req, res) => {
  res.json(await tripService.getTripDetail(companyOf(req), userOf(req).role, req.params.id));
});

/** Printable LR as an HTML page. */
export const lr = asyncHandler(async (req, res) => {
  await loadTrip(req.params.id, companyOf(req));
  sendHtml(res, await lrHtml(req.params.id));
});

/** The carrier's invoice as a printable page (this shipper's trips only). */
export const invoicePrint = asyncHandler(async (req, res) => {
  await loadTrip(req.params.id, companyOf(req));
  sendHtml(res, await invoiceHtml(req.params.id));
});

/** The POD photo the carrier uploaded (this shipper's trips only). */
export const podPhoto = asyncHandler(async (req, res) => {
  await loadTrip(req.params.id, companyOf(req));
  await sendPodPhoto(res, req.params.id);
});

/** Send the consignee a new delivery code. */
export const resendCodeOn = asyncHandler(async (req, res) => {
  await resendDeliveryCode(req.params.id, roleActorOf(req).id, { shipperId: companyOf(req) });
  res.json({ ok: true });
});

/** Confirm the goods reached the consignee without the code (note required). */
export const confirmDeliveryOn = asyncHandler(async (req, res) => {
  const body = bodyOf(req);
  const note = typeof body.note === 'string' ? body.note.trim().replace(/\s+/g, ' ') : '';
  if (!note || note.length > 200)
    throw badRequest('Say how you know the goods arrived.', {
      note: note ? 'Keep the note under 200 characters.' : 'Say how you know the goods arrived, e.g. consignee called.',
    });
  await confirmWithoutCode(req.params.id, companyOf(req), roleActorOf(req), note);
  res.json({ ok: true });
});

/** After a refused delivery: { decision: REDELIVER | RETURN | HOLD, note? }. */
export const decideRefusalOn = asyncHandler(async (req, res) => {
  const v = new Validator(bodyOf(req));
  const decision = v.oneOf('decision', 'what happens next', REFUSAL_DECISIONS);
  const note = v.text('note', 'the note for the carrier', { max: 200 });
  v.done();
  await decideRefusal(req.params.id, companyOf(req), roleActorOf(req), decision!, note);
  res.json({ ok: true });
});

/** A delivery photo (refusal, damage or the consignee's) of this shipper's trip. */
export const deliveryPhoto = asyncHandler(async (req, res) => {
  await loadTrip(req.params.id, companyOf(req));
  await sendDeliveryPhoto(res, req.params.id, req.params.photoId);
});

export const acceptPodDoc = asyncHandler(async (req, res) => {
  await acceptPod(req.params.id, companyOf(req), roleActorOf(req));
  res.json({ ok: true });
});

export const hardCopy = asyncHandler(async (req, res) => {
  await markHardCopy(req.params.id, companyOf(req), roleActorOf(req));
  res.json({ ok: true });
});

export const raiseClaimOn = asyncHandler(async (req, res) => {
  const claim = await raiseClaim(req.params.id, companyOf(req), roleActorOf(req), parseClaim(bodyOf(req)));
  res.status(201).json({ claim: { id: claim.id, number: claim.number } });
});

export const withdrawClaimOn = asyncHandler(async (req, res) => {
  await withdrawClaim(req.params.claimId, companyOf(req), roleActorOf(req));
  res.json({ ok: true });
});

export const approveInvoiceOn = asyncHandler(async (req, res) => {
  await approveInvoice(req.params.id, companyOf(req), roleActorOf(req));
  res.json({ ok: true });
});

export const queryInvoiceOn = asyncHandler(async (req, res) => {
  await queryInvoice(req.params.id, companyOf(req), roleActorOf(req), parseInvoiceQuery(bodyOf(req)));
  res.json({ ok: true });
});

export const payInvoiceOn = asyncHandler(async (req, res) => {
  const { mode, reference } = parsePayment(bodyOf(req));
  await payInvoice(req.params.id, companyOf(req), roleActorOf(req), mode, reference);
  res.json({ ok: true });
});

/** After "No carrier accepted": offer again from the lowest contract rate (re-priced from current rate cards). */
export const sendAgainOn = asyncHandler(async (req, res) => {
  const { id, name } = userOf(req);
  res.json({ ok: true, ...(await sendAgain(req.params.id, companyOf(req), { id, name })) });
});

/** Closed with no winner: ask every eligible carrier for a quote by a new deadline. */
export const broadcastOn = asyncHandler(async (req, res) => {
  const { id, name } = userOf(req);
  const r = await broadcastNow(req.params.id, companyOf(req), { id, name }, parseBroadcast(bodyOf(req)));
  res.json({ ok: true, ...r });
});

/** Award a carrier's quote (the amount is the one on the quote). */
export const awardOn = asyncHandler(async (req, res) => {
  const { id, name } = userOf(req);
  const { quoteId, reason } = parseAward(bodyOf(req));
  // { pending: false, carrier, amount } when awarded, { pending: true, approvalId } when it needs approval.
  res.json({ ok: true, ...(await awardQuote(req.params.id, companyOf(req), { id, name }, quoteId, reason)) });
});

export const cancel = asyncHandler(async (req, res) => {
  const { reason, note } = parseCancel(bodyOf(req));
  await cancelTrip(req.params.id, companyOf(req), roleActorOf(req), reason, note);
  res.json({ ok: true });
});

export const edit = asyncHandler(async (req, res) => {
  const r = await editBooking(req.params.id, companyOf(req), roleActorOf(req), parseBookingEdit(bodyOf(req)));
  res.json({ ok: true, ...r });
});

export const extend = asyncHandler(async (req, res) => {
  const until = await extendDeadline(req.params.id, companyOf(req), roleActorOf(req), parseExtend(bodyOf(req)));
  res.json({ ok: true, quoteDeadline: until });
});

export const approveFix = asyncHandler(async (req, res) => {
  await decideFix(req.params.id, companyOf(req), roleActorOf(req), true, null);
  res.json({ ok: true });
});

export const rejectFix = asyncHandler(async (req, res) => {
  await decideFix(req.params.id, companyOf(req), roleActorOf(req), false, parseFixRejection(bodyOf(req)));
  res.json({ ok: true });
});

/** The shipper adds a reason (material not ready, dock delay, ...). The carrier is told. */
export const addReason = asyncHandler(async (req, res) => {
  const u = userOf(req);
  const body = bodyOf(req);
  const eta = typeof body.eta === 'string' && body.eta ? new Date(body.eta) : null;
  await loadTrip(req.params.id, companyOf(req));
  const { reason } = await inTxValue((db) =>
    recordReasonTx(
      db,
      { id: req.params.id! },
      'SHIPPER',
      { id: u.id, name: u.name, companyId: companyOf(req) },
      {
        category: String(body.category ?? ''),
        note: typeof body.note === 'string' ? body.note : null,
        eta,
      },
    ),
  );
  res.status(201).json({ reason });
});

/** Reasons from both sides, newest first. */
export const reasons = asyncHandler(async (req, res) => {
  await loadTrip(req.params.id, companyOf(req));
  res.json({ reasons: await listReasons(req.params.id!, companyOf(req)) });
});

/** The invoices behind this shipment with their cargo lines' tax data (HSN, unit, rates). */
export const goodsInvoices = asyncHandler(async (req, res) => {
  res.json(await listGoodsInvoices(req.params.id, companyOf(req)));
});

/** Fill in or correct invoice and tax data after award; blocked once an e-way bill exists for the invoice. */
export const patchGoodsInvoiceOn = asyncHandler(async (req, res) => {
  const r = await patchGoodsInvoice(req.params.id, req.params.invoiceId, companyOf(req), roleActorOf(req), bodyOf(req));
  res.json({ ok: true, ...r });
});

/** The e-way bills the carrier made for this shipment (number, status, valid till, vehicle). Own company only. */
export const eway = asyncHandler(async (req, res) => {
  res.json(await listForTrip(req.params.id, { kind: 'SHIPPER', companyId: companyOf(req) }));
});

/** Printable e-way bill page. */
export const ewayPrint = asyncHandler(async (req, res) => {
  const r = await printEwb(req.params.id, req.params.ewbId, { kind: 'SHIPPER', companyId: companyOf(req) });
  res.type(r.contentType).send(r.body);
});
