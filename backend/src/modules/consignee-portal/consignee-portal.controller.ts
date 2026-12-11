import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, userOf } from '../../utils/request.utils';
import { readTripFile, sendTripFile } from '../documents/trip-file.service';
import { sendPodPhoto } from '../documents/pod-photo.service';
import * as service from './consignee-portal.service';
import { parseReadiness, parseReceipt } from './consignee-portal.validation';

/** The signed-in consignee: their Consignee record and the shipper that owns it (set by requireConsignee). */
const ctxOf = (req: Request): service.ConsigneeCtx => {
  const u = userOf(req);
  return { consigneeId: u.consigneeId!, shipperId: u.companyId, actor: actorOf(req) };
};

export const home = asyncHandler(async (req, res) => {
  res.json(await service.consigneeHome(ctxOf(req)));
});

export const shipments = asyncHandler(async (req, res) => {
  const tab = req.query.tab === 'history' ? 'history' : 'incoming';
  res.json({ shipments: await service.consigneeShipments(ctxOf(req), tab, String(req.query.q ?? '')) });
});

export const shipment = asyncHandler(async (req, res) => {
  res.json({ shipment: await service.consigneeShipmentDetail(req.params.id, ctxOf(req)) });
});

export const ready = asyncHandler(async (req, res) => {
  const ctx = ctxOf(req);
  await service.consigneeShipmentDetail(req.params.id, ctx);
  const { note } = parseReadiness(bodyOf(req));
  res.json({ shipment: await service.confirmReadiness(req.params.id, ctx, note) });
});

export const receipt = asyncHandler(async (req, res) => {
  const ctx = ctxOf(req);
  await service.consigneeShipmentDetail(req.params.id, ctx);
  res.json({ shipment: await service.confirmReceipt(req.params.id, ctx, parseReceipt(bodyOf(req))) });
});

export const addFile = asyncHandler(async (req, res) => {
  const ctx = ctxOf(req);
  await service.consigneeShipmentDetail(req.params.id, ctx);
  res.status(201).json({ shipment: await service.addReceiptFile(req.params.id, ctx, readTripFile(req.file)) });
});

export const file = asyncHandler(async (req, res) => {
  await service.consigneeShipmentDetail(req.params.id, ctxOf(req));
  await sendTripFile(res, req.params.id, req.params.fileId, ['RECEIPT']);
});

export const podPhoto = asyncHandler(async (req, res) => {
  await service.consigneeShipmentDetail(req.params.id, ctxOf(req));
  await sendPodPhoto(res, req.params.id);
});

export const profile = asyncHandler(async (req, res) => {
  res.json({ profile: await service.consigneeProfile(ctxOf(req)) });
});
