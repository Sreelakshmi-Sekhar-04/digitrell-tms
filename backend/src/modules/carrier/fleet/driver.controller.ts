import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import * as driverService from './driver.service';
import * as leaveService from './leave.service';
import * as loginService from './driver-login.service';
import { parseUpiReference, readDriver } from './fleet.validation';

export const list = asyncHandler(async (req, res) => {
  const drivers = await driverService.listDrivers(
    companyOf(req),
    actorOf(req).id,
    req.query.includeInactive === 'true',
  );
  res.json({ drivers });
});

/** Invite the driver to the app: { invitePath, phone }. */
export const invite = asyncHandler(async (req, res) => {
  const onlyIfNotJoined = req.body?.onlyIfNotJoined === true;
  res.status(201).json(await loginService.inviteDriver(companyOf(req), actorOf(req).id, req.params.id, onlyIfNotJoined));
});

export const create = asyncHandler(async (req, res) => {
  const data = readDriver(bodyOf(req), false);
  // { driver, appLogin }: the one-time app link, or why no login was made.
  res.status(201).json(await driverService.createDriver(companyOf(req), actorOf(req).id, data));
});

export const update = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const existing = await driverService.loadDriver(req.params.id, carrierId);
  const data = readDriver(bodyOf(req), true);
  // { driver, appNotice? }: whether the old app link stopped, and the number an active login still signs in with.
  res.json(await driverService.updateDriver(carrierId, actorOf(req).id, existing, data));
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

export const listLeave = asyncHandler(async (req, res) => {
  res.json(await leaveService.listLeave(companyOf(req), req.params.id));
});
export const addLeave = asyncHandler(async (req, res) => {
  res.status(201).json(await leaveService.addLeave(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)));
});
export const cancelLeave = asyncHandler(async (req, res) => {
  res.json(await leaveService.cancelLeave(companyOf(req), actorOf(req).id, req.params.id, req.params.leaveId));
});
