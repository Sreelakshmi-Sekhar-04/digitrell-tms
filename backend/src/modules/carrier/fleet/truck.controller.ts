import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { readTruckDocFile, removeTruckDoc, uploadTruckDoc } from './document.service';
import { readTruck } from './fleet.validation';
import * as truckService from './truck.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await truckService.listTrucks(companyOf(req), req.query.includeInactive === 'true'));
});

export const create = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const data = await readTruck(bodyOf(req), false, (id) => truckService.isActiveDriver(carrierId, id));
  res.status(201).json({ truck: await truckService.createTruck(carrierId, actorOf(req).id, data) });
});

export const update = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const existing = await truckService.loadTruck(req.params.id, carrierId);
  const data = await readTruck(bodyOf(req), true, (id) => truckService.isActiveDriver(carrierId, id));
  res.json({ truck: await truckService.updateTruck(carrierId, actorOf(req).id, existing, data) });
});

export const uploadDocument = asyncHandler(async (req, res) => {
  const document = await uploadTruckDoc(companyOf(req), actorOf(req).id, req.params.id, req.params.docKey, req.file);
  res.status(201).json({ document });
});

export const documentFile = asyncHandler(async (req, res) => {
  const f = await readTruckDocFile(companyOf(req), req.params.id, req.params.docKey);
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(f.data);
});

export const removeDocument = asyncHandler(async (req, res) => {
  await removeTruckDoc(companyOf(req), actorOf(req).id, req.params.id, req.params.docKey);
  res.json({ ok: true });
});
