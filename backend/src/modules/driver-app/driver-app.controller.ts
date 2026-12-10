import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf, userOf } from '../../utils/request.utils';
import { parseDelivered } from '../carrier/loads/load.validation';
import { readFieldFile, scopedReport, sendFieldReportFile } from '../field-reports/field-report.service';
import * as service from './driver-app.service';
import { parseDriverPod, parseReport, parseStep } from './driver-app.validation';

/** The signed-in driver's scope (set by requireDriver). */
const scopeOf = (req: Request): service.DriverScope => ({ driverId: req.driverId!, carrierId: companyOf(req) });

export const me = asyncHandler(async (req, res) => {
  res.json(await service.me(userOf(req).id, scopeOf(req)));
});

export const trips = asyncHandler(async (req, res) => {
  res.json(await service.listTrips(scopeOf(req), req.query.scope === 'history' ? 'history' : 'active'));
});

export const trip = asyncHandler(async (req, res) => {
  res.json(await service.tripDetail(req.params.id, scopeOf(req)));
});

export const acknowledge = asyncHandler(async (req, res) => {
  await service.acknowledge(req.params.id, scopeOf(req), actorOf(req));
  res.json({ ok: true });
});

export const step = asyncHandler(async (req, res) => {
  await service.recordStep(req.params.id, scopeOf(req), actorOf(req), parseStep(bodyOf(req)));
  res.json({ ok: true });
});

export const delivered = asyncHandler(async (req, res) => {
  await service.delivered(req.params.id, scopeOf(req), actorOf(req), parseDelivered(bodyOf(req)));
  res.json({ ok: true });
});

export const pod = asyncHandler(async (req, res) => {
  const photo = readFieldFile(req.file);
  await service.pod(req.params.id, scopeOf(req), actorOf(req), { ...parseDriverPod(bodyOf(req)), photo });
  res.json({ ok: true });
});

export const report = asyncHandler(async (req, res) => {
  const file = readFieldFile(req.file);
  const id = await service.report(req.params.id, scopeOf(req), actorOf(req), parseReport(bodyOf(req)), file);
  res.status(201).json({ ok: true, reportId: id });
});

export const reportFile = asyncHandler(async (req, res) => {
  const s = scopeOf(req);
  await scopedReport(req.params.reportId, { id: req.params.id, driverId: s.driverId, carrierId: s.carrierId });
  await sendFieldReportFile(res, req.params.reportId);
});
