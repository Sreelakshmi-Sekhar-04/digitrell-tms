import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, userOf } from '../../utils/request.utils';
import { readTripFile, sendTripFile } from '../documents/trip-file.service';
import { sendPodPhoto } from '../documents/pod-photo.service';
import * as service from './driver-portal.service';
import { parseDriverIssue, parseDriverStep, parsePodRemarks } from './driver-portal.validation';

/** The signed-in driver: their Driver record and carrier (set by requireDriver). */
const ctxOf = (req: Request): service.DriverCtx => {
  const u = userOf(req);
  return { driverId: u.driverId!, carrierId: u.companyId, actor: actorOf(req) };
};

export const home = asyncHandler(async (req, res) => {
  res.json(await service.driverHome(ctxOf(req)));
});

export const trips = asyncHandler(async (req, res) => {
  const tab = req.query.tab === 'history' ? 'history' : 'current';
  res.json({ trips: await service.driverTrips(ctxOf(req), tab) });
});

export const trip = asyncHandler(async (req, res) => {
  res.json({ trip: await service.driverTripDetail(req.params.id, ctxOf(req)) });
});

export const step = asyncHandler(async (req, res) => {
  const ctx = ctxOf(req);
  // The trip is checked first so another driver's trip id is a 404 whatever the body holds.
  await service.driverTripDetail(req.params.id, ctx);
  res.json({ trip: await service.recordDriverStep(req.params.id, ctx, parseDriverStep(bodyOf(req))) });
});

export const pod = asyncHandler(async (req, res) => {
  const ctx = ctxOf(req);
  await service.driverTripDetail(req.params.id, ctx);
  const { remarks } = parsePodRemarks(bodyOf(req));
  res.json({ trip: await service.driverPod(req.params.id, ctx, remarks, readTripFile(req.file)) });
});

export const podPhoto = asyncHandler(async (req, res) => {
  await service.driverTripDetail(req.params.id, ctxOf(req));
  await sendPodPhoto(res, req.params.id);
});

export const issue = asyncHandler(async (req, res) => {
  const ctx = ctxOf(req);
  await service.driverTripDetail(req.params.id, ctx);
  const d = parseDriverIssue(bodyOf(req));
  res.status(201).json({ trip: await service.reportDriverIssue(req.params.id, ctx, d, readTripFile(req.file)) });
});

export const file = asyncHandler(async (req, res) => {
  await service.driverTripDetail(req.params.id, ctxOf(req));
  await sendTripFile(res, req.params.id, req.params.fileId, ['DRIVER_ISSUE']);
});

export const profile = asyncHandler(async (req, res) => {
  res.json({ profile: await service.driverProfile(ctxOf(req)) });
});
