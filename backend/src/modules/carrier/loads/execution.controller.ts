import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { issueLr, lrHtml, reissueLr } from '../../documents/lr.service';
import { readTripFile } from '../../documents/trip-file.service';
import { sendPodPhoto } from '../../documents/pod-photo.service';
import { readCopy } from '../../documents/lr-render.service';
import { podSummary, readPodPages } from '../../documents/pod-page.service';
import { assignTruck } from '../execution/assignment.service';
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

// ---------- Truck and driver (phase 4) and the LR (carrier-issued) ----------

/** Assign or change the truck and driver. Compliance problems need an owner override with a reason. */
export const assign = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await assignTruck(req.params.id, carrierId, actorOf(req), v.parseAssign(bodyOf(req)));
  res.json({ ok: true });
});

/** Issue the LR (and the e-way bill record when given) from the carrier's own series: Truck assigned → Ready for pickup. */
export const issue = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const { ewayBill } = v.parseLrIssue(bodyOf(req));
  const { id, name } = actorOf(req);
  res.json({ ok: true, lrNumber: await issueLr(req.params.id, carrierId, { id, name }, { ewayBill, strict: true }) });
});

/** Void the current LR and issue a new number (reason required), until the truck leaves for the drop. */
export const reissue = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const input = v.parseLrReissue(bodyOf(req));
  const { id, name } = actorOf(req);
  res.json({ ok: true, lrNumber: await reissueLr(req.params.id, carrierId, { id, name }, { ...input, strict: true }) });
});

/** Printable LR (any carrier user; the load must be this carrier's). */
export const printLr = asyncHandler(async (req, res) => {
  await loadService.loadWithLr(req.params.id, companyOf(req));
  res.type('html').send(await lrHtml(req.params.id, readCopy(req.query.copy)));
});

// ---------- Phase 5: on the road ----------

/** Record a driver step in order: REACHED_PICKUP, LOADED (needs eta unless one is known), LOCATION (needs location), REACHED_DROP. */
export const event = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const photo = readTripFile(req.file);
  await recordEvent(req.params.id, carrierId, actorOf(req), { ...v.parseTrackingEvent(bodyOf(req)), photo });
  res.json({ ok: true });
});

/** Delivered: quantities received in good order and damaged. Needs Reached drop first. */
export const delivered = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await markDelivered(req.params.id, carrierId, actorOf(req), {
    ...v.parseDelivered(bodyOf(req)),
    photo: readTripFile(req.file),
  });
  res.json({ ok: true });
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
  await resumeTrip(req.params.id, companyOf(req), actorOf(req), v.parseResolve(bodyOf(req)));
  res.json({ ok: true });
});

/** Signed POD, one or more pages (field `files`): the LR number as on the signed copy, optional remarks. Waits for the shipper to verify. */
export const pod = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const input = v.parsePod(bodyOf(req));
  const pages = readPodPages(req.files as Express.Multer.File[] | undefined);
  await loadService.loadFor(req.params.id, carrierId);
  await uploadPod(req.params.id, carrierId, actorOf(req), { ...input, pages });
  res.json({ ok: true });
});

/** POD status of one of this carrier's loads: current POD (status, reason, pages) and earlier ones. */
export const podStatus = asyncHandler(async (req, res) => {
  await loadService.loadFor(req.params.id, companyOf(req));
  res.json({ pod: await podSummary(req.params.id) });
});

/** The POD photo of one of this carrier's loads. */
export const podPhoto = asyncHandler(async (req, res) => {
  await loadService.loadFor(req.params.id, companyOf(req));
  await sendPodPhoto(res, req.params.id);
});

/** Answer a claim the shipper raised: { accept: true } or { accept: false, note } (a reason is required to dispute). */
export const claimResponse = asyncHandler(async (req, res) => {
  const { accept, note } = v.parseClaimResponse(bodyOf(req));
  await respondClaim(req.params.id, companyOf(req), actorOf(req), accept, note);
  res.json({ ok: true });
});
