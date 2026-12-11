import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import * as driverService from './driver.service';
import { readLicenceFile, removeLicence, uploadLicence } from './driver-document.service';
import { parseUpiReference, readDriver } from './fleet.validation';
import { grantDriverAccess, revokeDriverAccess } from '../../users/portal-access.service';

/** `undefined` leaves the usual truck alone; null or an id sets / clears it. */
const usualTruckOf = (body: Record<string, unknown>) =>
  'usualTruckId' in body ? (body.usualTruckId ? String(body.usualTruckId) : null) : undefined;

export const list = asyncHandler(async (req, res) => {
  const drivers = await driverService.listDrivers(
    companyOf(req),
    actorOf(req).id,
    req.query.includeInactive === 'true',
  );
  res.json({ drivers });
});

export const create = asyncHandler(async (req, res) => {
  const body = bodyOf(req);
  const data = readDriver(body, false);
  res.status(201).json({
    driver: await driverService.createDriver(companyOf(req), actorOf(req).id, data, usualTruckOf(body)),
  });
});

export const update = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const existing = await driverService.loadDriver(req.params.id, carrierId);
  const body = bodyOf(req);
  const data = readDriver(body, true);
  res.json({ driver: await driverService.updateDriver(carrierId, actorOf(req).id, existing, data, usualTruckOf(body)) });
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

export const uploadLicenceFile = asyncHandler(async (req, res) => {
  res.status(201).json({ file: await uploadLicence(companyOf(req), actorOf(req).id, req.params.id, req.file) });
});

export const licenceFile = asyncHandler(async (req, res) => {
  const f = await readLicenceFile(companyOf(req), req.params.id);
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(f.data);
});

export const removeLicenceFile = asyncHandler(async (req, res) => {
  await removeLicence(companyOf(req), actorOf(req).id, req.params.id);
  res.json({ ok: true });
});
