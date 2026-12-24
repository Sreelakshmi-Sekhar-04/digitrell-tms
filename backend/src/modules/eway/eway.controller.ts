import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import { listForTrip, printConsolidated, printEwb } from './eway.query';
import * as svc from './eway.service';
import * as v from './eway.validation';

/** Carrier e-way bill endpoints. Roles are checked in the routes; every call is scoped to the carrier company. */

const who = (req: Request) => {
  const { id, name } = actorOf(req);
  return { id, name };
};
/** The mock failure switch (ignored unless the server allows it). */
const mockFail = (req: Request) => {
  const h = req.headers['x-ewb-mock-fail'];
  return typeof h === 'string' && h ? h : undefined;
};
const tripId = (req: Request) => req.params.id;

export const list = asyncHandler(async (req, res) => {
  res.json(await listForTrip(tripId(req), { kind: 'CARRIER', companyId: companyOf(req) }));
});

export const preview = asyncHandler(async (req, res) => {
  const d = v.parseGenerate({ distanceKm: req.query.distanceKm, withVehicle: req.query.withVehicle === 'true' });
  res.json(await svc.preview(tripId(req), req.params.invoiceId, companyOf(req), d));
});

export const generate = asyncHandler(async (req, res) => {
  const d = v.parseGenerate(bodyOf(req));
  res.status(201).json(await svc.generate(tripId(req), req.params.invoiceId, companyOf(req), who(req), d, mockFail(req)));
});

export const requestData = asyncHandler(async (req, res) => {
  res.json(await svc.requestData(tripId(req), companyOf(req), who(req), v.parseRequestData(bodyOf(req))));
});

export const fetchExisting = asyncHandler(async (req, res) => {
  res.status(201).json(await svc.fetchExisting(tripId(req), companyOf(req), who(req), v.parseFetch(bodyOf(req)), mockFail(req)));
});

export const manual = asyncHandler(async (req, res) => {
  res.status(201).json(await svc.recordManual(tripId(req), companyOf(req), who(req), v.parseManual(bodyOf(req))));
});

export const vehicle = asyncHandler(async (req, res) => {
  res.json(await svc.updateVehicle(tripId(req), req.params.ewbId, companyOf(req), who(req), v.parseVehicle(bodyOf(req)), mockFail(req)));
});

export const cancel = asyncHandler(async (req, res) => {
  res.json(await svc.cancel(tripId(req), req.params.ewbId, companyOf(req), who(req), v.parseCancel(bodyOf(req)), mockFail(req)));
});

export const extend = asyncHandler(async (req, res) => {
  res.json(await svc.extend(tripId(req), req.params.ewbId, companyOf(req), who(req), v.parseExtend(bodyOf(req)), mockFail(req)));
});

export const consolidate = asyncHandler(async (req, res) => {
  res.status(201).json(await svc.consolidate(tripId(req), companyOf(req), who(req), v.parseConsolidate(bodyOf(req)), mockFail(req)));
});

export const print = asyncHandler(async (req, res) => {
  const out = await printEwb(tripId(req), req.params.ewbId, { kind: 'CARRIER', companyId: companyOf(req) });
  res.type(out.contentType).send(out.body);
});

export const printCons = asyncHandler(async (req, res) => {
  const out = await printConsolidated(tripId(req), req.params.cid, companyOf(req));
  res.type(out.contentType).send(out.body);
});
