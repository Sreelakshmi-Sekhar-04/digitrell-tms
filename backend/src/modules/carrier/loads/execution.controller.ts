import { asyncHandler } from '../../../utils/async-handler';
import { resendDeliveryCode } from '../../trips/delivery-code.service';
import { recordRefusal, sendDeliveryPhoto } from '../../trips/delivery.service';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { badRequest, notFound } from '../../../errors/http-error';
import { prisma } from '../../../lib/prisma';
import { inTxValue } from '../../trips/trip.tx';
import { listReasons, recordReasonTx } from '../../trips/trip-reason.service';
import { issueLr, lrHtml, reissueLr } from '../../documents/lr.service';
import { sendPodPhoto } from '../../documents/pod-photo.service';
import { invoiceHtml } from '../../documents/invoice.html';
import { sendHtml } from '../../documents/html.response';
import { assignTruck, assignmentOptions } from '../execution/assignment.service';
import {
  markDelivered,
  proposeCarrierFix,
  recordEvent,
  reportProblem,
  respondClaim,
  resumeTrip,
  uploadPod,
} from '../execution/on-road.service';
import * as loadService from './load.service';
import * as v from './load.validation';

/** Photos and the POD are only for the carrier the load was awarded to, not every carrier it was offered to. */
async function ownLoad(id: string, carrierId: string) {
  const t = await prisma.trip.findFirst({ where: { id, carrierId }, select: { id: true } });
  if (!t) throw notFound('That shipment no longer exists, or it is not assigned to your company.');
}

// ---------- Truck and driver (phase 4) and the LR (carrier-issued) ----------

/** Assign or change the truck and driver. Compliance problems need an owner override with a reason. */
export const assign = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const { ewbVehicleUpdateNeeded } = await assignTruck(
    req.params.id,
    carrierId,
    actorOf(req),
    v.parseAssign(bodyOf(req)),
  );
  res.json({ ok: true, ewbVehicleUpdateNeeded });
});

/** Fresh truck and driver choices for the assign form (after a quick-add): same rules as the load detail. */
export const assignmentChoices = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const trip = await prisma.trip.findFirst({
    where: { id: req.params.id, carrierId },
    select: { id: true, truckType: true },
  });
  if (!trip) throw notFound('That shipment no longer exists, or it is not assigned to your company.');
  res.json({ assignment: await assignmentOptions(carrierId, trip) });
});

/** Issue the LR from the carrier's own series: Truck assigned → Ready for pickup. */
export const issue = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const { lr, ewbOverride } = v.parseLrIssue(bodyOf(req));
  const { id, name, roles } = actorOf(req);
  res.json({ ok: true, lrNumber: await issueLr(req.params.id, carrierId, { id, name, roles }, { lr, ewbOverride }) });
});

/** Void the current LR and issue a new number (reason required), until the truck leaves for the drop. */
export const reissue = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const input = v.parseLrReissue(bodyOf(req));
  const { id, name, roles } = actorOf(req);
  res.json({ ok: true, lrNumber: await reissueLr(req.params.id, carrierId, { id, name, roles }, input) });
});

/** Printable LR (any carrier user; the load must be this carrier's). */
export const printLr = asyncHandler(async (req, res) => {
  await loadService.loadWithLr(req.params.id, companyOf(req));
  sendHtml(res, await lrHtml(req.params.id));
});

// ---------- Phase 5: on the road ----------

/** Record a driver step in order: REACHED_PICKUP, LOADED (eta optional), LOCATION (needs location), REACHED_DROP. */
export const event = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await recordEvent(req.params.id, carrierId, actorOf(req), v.parseTrackingEvent(bodyOf(req)));
  res.json({ ok: true });
});

/** Send the consignee a new delivery code (the carrier never sees it). */
export const resendCode = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await resendDeliveryCode(req.params.id, actorOf(req).id, { carrierId });
  res.json({ ok: true });
});

/** Delivered: quantities received and the consignee's delivery code. Needs Reached drop first. */
export const delivered = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const photos = v.readDeliveryPhotos(req.files);
  await markDelivered(req.params.id, carrierId, actorOf(req), { ...v.parseDelivered(bodyOf(req)), photos });
  res.json({ ok: true });
});

/** The consignee refused the delivery: reason, remarks and up to 3 photos. The trip goes on hold for the shipper. */
export const refused = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const photos = v.readDeliveryPhotos(req.files);
  await loadService.loadFor(req.params.id, carrierId);
  await recordRefusal(req.params.id, carrierId, actorOf(req), { ...v.parseRefusal(bodyOf(req)), photos });
  res.json({ ok: true });
});

/** A delivery photo (refusal, damage or the consignee's) of one of this carrier's loads. */
export const deliveryPhoto = asyncHandler(async (req, res) => {
  await ownLoad(req.params.id, companyOf(req));
  await sendDeliveryPhoto(res, req.params.id, req.params.photoId);
});

/** Report a problem on the road (trip goes ON_HOLD, except a plain delay, which is a notice). The fix may come with it. */
export const reportException = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const exceptionId = await reportProblem(req.params.id, carrierId, actorOf(req), v.parseException(bodyOf(req)));
  res.status(201).json({ ok: true, exceptionId });
});

/** Propose (or replace) the fix for an open problem. A cost charged to the shipper waits for the shipper's decision. */
export const proposeFix = asyncHandler(async (req, res) => {
  await proposeCarrierFix(req.params.id, companyOf(req), actorOf(req), v.parseProposal(req.body));
  res.json({ ok: true });
});

/** The fix is done: back on the road (after a swap, the new truck and driver are checked again). Optional newEta (ISO). */
export const resolveException = asyncHandler(async (req, res) => {
  const { ewbVehicleUpdateNeeded } = await resumeTrip(
    req.params.id,
    companyOf(req),
    actorOf(req),
    v.parseResolve(bodyOf(req)),
  );
  res.json({ ok: true, ewbVehicleUpdateNeeded });
});

/** Signed POD: the LR number as on the signed copy (compared with the issued LR), optional photo, optional remarks. */
export const pod = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const photo = v.readPodPhoto(req.file);
  await loadService.loadFor(req.params.id, carrierId);
  await uploadPod(req.params.id, carrierId, actorOf(req), { ...v.parsePod(bodyOf(req)), photo });
  res.json({ ok: true });
});

/** The invoice of one of this carrier's loads as a printable page. */
export const invoicePrint = asyncHandler(async (req, res) => {
  await ownLoad(req.params.id, companyOf(req));
  sendHtml(res, await invoiceHtml(req.params.id));
});

/** The POD photo of one of this carrier's loads. */
export const podPhoto = asyncHandler(async (req, res) => {
  await ownLoad(req.params.id, companyOf(req));
  await sendPodPhoto(res, req.params.id);
});

/** Answer a claim the shipper raised: { accept: true } or { accept: false, note } (a reason is required to dispute). */
export const claimResponse = asyncHandler(async (req, res) => {
  const { accept, note } = v.parseClaimResponse(bodyOf(req));
  await respondClaim(req.params.id, companyOf(req), actorOf(req), accept, note);
  res.json({ ok: true });
});

// ---------- Reasons (two-way: the shipper's and this carrier's, only while the load is assigned to this carrier) ----------

/** Reasons from both sides, newest first. The load must be assigned to the caller's company. */
export const reasons = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  res.json({ reasons: await listReasons(req.params.id, carrierId) });
});

/** A standalone carrier reason: { category, note?, eta? }. The shipper gets a bell notification. */
export const addReason = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const body = bodyOf(req);
  const eta = typeof body.eta === 'string' && body.eta ? new Date(body.eta) : null;
  if (eta && Number.isNaN(eta.getTime()))
    throw badRequest('The new ETA is not a valid date.', { eta: 'Not a valid date.' });
  const { id, name } = actorOf(req);
  const { reason } = await inTxValue((db) =>
    recordReasonTx(
      db,
      { id: req.params.id },
      'CARRIER',
      { id, name, companyId: carrierId },
      {
        category: String(body.category ?? ''),
        note: typeof body.note === 'string' ? body.note : null,
        eta,
      },
    ),
  );
  res.status(201).json({ reason });
});
