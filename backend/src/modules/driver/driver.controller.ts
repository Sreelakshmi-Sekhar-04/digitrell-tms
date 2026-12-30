import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import { badRequest } from '../../errors/http-error';
import * as v from '../carrier/loads/load.validation';
import * as service from './driver.service';
import * as cal from './driver-calendar.service';
import type { DriverCtx } from './driver.service';
import { lrHtml } from '../documents/lr.service';
import { sendHtml } from '../documents/html.response';
import { sendPodPhoto } from '../documents/pod-photo.service';

/** The signed-in driver (requireDriver ran first, so driverId is set). */
const ctxOf = (req: Request): DriverCtx => ({
  actorId: req.user!.id,
  name: req.user!.name,
  carrierId: req.user!.companyId,
  driverId: req.user!.driverId!,
  channel: 'APP',
});

export const list = asyncHandler(async (req, res) => {
  res.json({ trips: await service.listTrips(ctxOf(req)) });
});

export const detail = asyncHandler(async (req, res) => {
  res.json({ trip: await service.tripDetail(ctxOf(req), req.params.id) });
});

/** REACHED_PICKUP, LOADED (eta optional), LOCATION (needs location), REACHED_DROP. */
export const event = asyncHandler(async (req, res) => {
  await service.recordStep(ctxOf(req), req.params.id, v.parseTrackingEvent(bodyOf(req)));
  res.json({ ok: true });
});

/** Sends the consignee a new delivery code. */
export const resendCode = asyncHandler(async (req, res) => {
  await service.resendCode(ctxOf(req), req.params.id);
  res.json({ ok: true });
});

/** { goodQty, damagedQty, shortQty?, remarks?, otp }: the consignee's code is needed unless receipt is already confirmed. */
export const delivered = asyncHandler(async (req, res) => {
  await service.deliver(ctxOf(req), req.params.id, v.parseDelivered(bodyOf(req)));
  res.json({ ok: true });
});

/**
 * { kind: DELAY|BREAKDOWN|ACCIDENT|OTHER, description (200 chars, shown to the shipper), eta?, reason?, location? }.
 * The arrival time goes with a DELAY only. The driver proposes no fix.
 */
export const problem = asyncHandler(async (req, res) => {
  const { kind, description } = v.parseException({ kind: bodyOf(req).kind, description: bodyOf(req).description });
  const arrival = v.parseArrival(bodyOf(req));
  if (arrival && kind !== 'DELAY')
    throw badRequest('Give a new arrival time with a delay report.', { eta: 'Only a delay report takes a new arrival time.' });
  await service.problem(ctxOf(req), req.params.id, { kind, description, arrival });
  res.status(201).json({ ok: true });
});

/** multipart: photo (JPG, PNG, WebP or PDF, up to 5 MB), optional remarks. */
export const pod = asyncHandler(async (req, res) => {
  const photo = v.readPodPhoto(req.file);
  if (!photo) throw badRequest('Take a photo of the signed LR.', { photo: 'Take a photo of the signed LR.' });
  const remarks = String(bodyOf(req).remarks ?? '').trim().slice(0, 200) || null;
  await service.uploadDriverPod(ctxOf(req), req.params.id, photo, remarks);
  res.json({ ok: true });
});

/** The LR of the driver's own trip, without the freight (a driver never sees money). */
export const lr = asyncHandler(async (req, res) => {
  const t = await service.ownTrip(ctxOf(req), req.params.id);
  sendHtml(res, await lrHtml(t.id, { hideFreight: true }));
});

/** The POD photo of the driver's own trip. */
export const podPhoto = asyncHandler(async (req, res) => {
  const t = await service.ownTrip(ctxOf(req), req.params.id);
  await sendPodPhoto(res, t.id);
});

export const ack = asyncHandler(async (req, res) => {
  res.json({ ok: true, ...(await service.acknowledge(ctxOf(req), req.params.id)) });
});

/** ?month=YYYY-MM (default: this month in India): the driver's own trip days and leave. */
export const calendar = asyncHandler(async (req, res) => {
  const month = typeof req.query.month === 'string' ? req.query.month : new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7);
  res.json(await cal.calendar(ctxOf(req), month));
});
