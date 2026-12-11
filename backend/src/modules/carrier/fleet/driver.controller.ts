import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import * as driverService from './driver.service';
import { parseUpiReference, readDriver } from './fleet.validation';
import { grantDriverAccess, revokeDriverAccess } from '../../users/portal-access.service';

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

/** Driver app login: grant (or send a fresh invite link) and revoke. */
export const grantAccess = asyncHandler(async (req, res) => {
  res.json({ access: await grantDriverAccess(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)) });
});

export const revokeAccess = asyncHandler(async (req, res) => {
  res.json({ access: await revokeDriverAccess(companyOf(req), actorOf(req).id, req.params.id) });
});
