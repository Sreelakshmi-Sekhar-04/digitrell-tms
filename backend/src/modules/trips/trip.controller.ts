import { asyncHandler } from '../../utils/async-handler';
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
import { sendPodPhoto } from '../documents/pod-photo.service';
import { cancelTrip, decideFix, editBooking, extendDeadline } from './exception.service';
import * as tripService from './trip.service';
import { changeConsignee, parseConsigneeChange } from './consignee-assignment.service';
import { scopedReport, sendFieldReportFile } from '../field-reports/field-report.service';
import { sendReceiptPhoto } from '../consignee-app/consignee-app.service';
import { actorOf } from '../../utils/request.utils';
import { roleActorOf } from './trip.utils';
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
  res.type('html').send(await lrHtml(req.params.id));
});

/** The POD photo the carrier uploaded (this shipper's trips only). */
export const podPhoto = asyncHandler(async (req, res) => {
  await loadTrip(req.params.id, companyOf(req));
  await sendPodPhoto(res, req.params.id);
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

/** Change (or set) the consignee with a reason; audited, and the consignee logins concerned are told. */
export const consignee = asyncHandler(async (req, res) => {
  await changeConsignee(req.params.id, companyOf(req), actorOf(req), parseConsigneeChange(bodyOf(req)));
  res.json({ ok: true });
});

/** The photo attached to a driver's report on one of this shipper's shipments. */
export const driverReportFile = asyncHandler(async (req, res) => {
  await scopedReport(req.params.reportId, { id: req.params.id, shipperId: companyOf(req) });
  await sendFieldReportFile(res, req.params.reportId);
});

/** A photo the consignee attached to the receipt. */
export const receiptPhoto = asyncHandler(async (req, res) => {
  await sendReceiptPhoto(res, req.params.id, req.params.photoId, { shipperId: companyOf(req) });
});
