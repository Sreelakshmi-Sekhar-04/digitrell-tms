import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import { badRequest } from '../../errors/http-error';
import * as v from '../carrier/loads/load.validation';
import * as service from './driver.service';
import type { DriverCtx } from './driver.service';

/** The signed-in driver (requireDriver ran first, so driverId is set). */
const ctxOf = (req: Request): DriverCtx => ({
  userId: req.user!.id,
  name: req.user!.name,
  carrierId: req.user!.companyId,
  driverId: req.user!.driverId!,
});

export const list = asyncHandler(async (req, res) => {
  res.json({ trips: await service.listTrips(ctxOf(req)) });
});

export const detail = asyncHandler(async (req, res) => {
  res.json({ trip: await service.tripDetail(ctxOf(req), req.params.id) });
});

/** REACHED_PICKUP, LOADED (needs eta unless one is known), LOCATION (needs location), REACHED_DROP. */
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

/** { kind: DELAY|BREAKDOWN|ACCIDENT|OTHER, description (200 chars, shown to the shipper) }. The driver proposes no fix. */
export const problem = asyncHandler(async (req, res) => {
  const { kind, description } = v.parseException({ kind: bodyOf(req).kind, description: bodyOf(req).description });
  await service.problem(ctxOf(req), req.params.id, { kind, description });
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

export const ack = asyncHandler(async (req, res) => {
  res.json({ ok: true, ...(await service.acknowledge(ctxOf(req), req.params.id)) });
});
