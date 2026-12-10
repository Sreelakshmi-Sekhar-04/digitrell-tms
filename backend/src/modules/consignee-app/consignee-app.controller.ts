import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, userOf } from '../../utils/request.utils';
import { readFieldFile } from '../field-reports/field-report.service';
import * as service from './consignee-app.service';
import { parseConfirm, parseReady } from './consignee-app.validation';

/** The signed-in consignee's scope (set by requireConsignee). */
const scopeOf = (req: Request): service.ConsigneeScope => ({ consigneeId: req.consigneeId!, shipperId: userOf(req).companyId });

export const me = asyncHandler(async (req, res) => {
  res.json(await service.me(userOf(req).id, scopeOf(req)));
});

export const shipments = asyncHandler(async (req, res) => {
  res.json(await service.listShipments(scopeOf(req), req.query.scope === 'history' ? 'history' : 'incoming'));
});

export const shipment = asyncHandler(async (req, res) => {
  res.json(await service.shipmentDetail(req.params.id, scopeOf(req)));
});

export const ready = asyncHandler(async (req, res) => {
  await service.markReady(req.params.id, scopeOf(req), actorOf(req), parseReady(bodyOf(req)));
  res.json({ ok: true });
});

export const confirm = asyncHandler(async (req, res) => {
  await service.confirmReceipt(req.params.id, scopeOf(req), actorOf(req), parseConfirm(bodyOf(req)));
  res.json({ ok: true });
});

export const addPhoto = asyncHandler(async (req, res) => {
  const id = await service.addPhoto(req.params.id, scopeOf(req), actorOf(req), readFieldFile(req.file));
  res.status(201).json({ ok: true, photoId: id });
});

export const photo = asyncHandler(async (req, res) => {
  const s = scopeOf(req);
  await service.sendReceiptPhoto(res, req.params.id, req.params.photoId, { consigneeId: s.consigneeId, shipperId: s.shipperId });
});
