import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import * as driverService from './driver.service';
import { parseUpiReference, readDriver } from './fleet.validation';
import { parseLoginEmail } from '../../consignees/consignee.validation';

export const list = asyncHandler(async (req, res) => {
  const drivers = await driverService.listDrivers(
    companyOf(req),
    actorOf(req).id,
    req.query.includeInactive === 'true',
  );
  res.json({ drivers });
});

export const create = asyncHandler(async (req, res) => {
  const data = readDriver(bodyOf(req), false);
  res.status(201).json({ driver: await driverService.createDriver(companyOf(req), actorOf(req).id, data) });
});

export const update = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const existing = await driverService.loadDriver(req.params.id, carrierId);
  const data = readDriver(bodyOf(req), true);
  res.json({ driver: await driverService.updateDriver(carrierId, actorOf(req).id, existing, data) });
});

export const approveUpi = asyncHandler(async (req, res) => {
  res.json({ driver: await driverService.approveUpiChange(companyOf(req), actorOf(req).id, req.params.id) });
});

export const rejectUpi = asyncHandler(async (req, res) => {
  res.json({ driver: await driverService.rejectUpiChange(companyOf(req), actorOf(req).id, req.params.id) });
});

export const verifyUpi = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const d = await driverService.loadDriverForVerify(carrierId, req.params.id);
  const reference = parseUpiReference(bodyOf(req));
  res.json({ driver: await driverService.verifyUpi(carrierId, actorOf(req).id, d, reference) });
});

export const enableLogin = asyncHandler(async (req, res) => {
  const email = parseLoginEmail(bodyOf(req));
  res.json(await driverService.enableDriverLogin(companyOf(req), actorOf(req).id, req.params.id, email));
});

export const revokeLogin = asyncHandler(async (req, res) => {
  res.json(await driverService.revokeDriverLogin(companyOf(req), actorOf(req).id, req.params.id));
});
