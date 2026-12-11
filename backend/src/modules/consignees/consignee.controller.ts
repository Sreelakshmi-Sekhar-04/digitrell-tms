import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import { grantConsigneeAccess, revokeConsigneeAccess } from '../users/portal-access.service';
import * as service from './consignee.service';
import { parseConsignee, parseConsigneeChoice } from './consignee.validation';

export const list = asyncHandler(async (req, res) => {
  const consignees = await service.listConsignees(
    companyOf(req),
    String(req.query.q ?? ''),
    req.query.includeInactive === 'true',
  );
  res.json({ consignees });
});

export const detail = asyncHandler(async (req, res) => {
  res.json({ consignee: await service.consigneeDetail(req.params.id, companyOf(req)) });
});

export const create = asyncHandler(async (req, res) => {
  const data = parseConsignee(bodyOf(req), false);
  res.status(201).json({ consignee: await service.createConsignee(companyOf(req), actorOf(req).id, data) });
});

export const update = asyncHandler(async (req, res) => {
  const existing = await service.loadConsignee(req.params.id, companyOf(req));
  const data = parseConsignee(bodyOf(req), true);
  res.json({ consignee: await service.updateConsignee(companyOf(req), actorOf(req).id, existing, data) });
});

export const grantAccess = asyncHandler(async (req, res) => {
  res.json({ access: await grantConsigneeAccess(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)) });
});

export const revokeAccess = asyncHandler(async (req, res) => {
  res.json({
    access: await revokeConsigneeAccess(companyOf(req), actorOf(req).id, req.params.id, req.params.userId),
  });
});

/** PUT /trips/:id/consignee: set, change (with a reason) or clear the shipment's receiving party. */
export const assignToTrip = asyncHandler(async (req, res) => {
  const { consigneeId, reason } = parseConsigneeChoice(bodyOf(req));
  const r = await service.assignConsignee(req.params.id, companyOf(req), actorOf(req).id, consigneeId, reason);
  res.json({ ok: true, ...r, history: await service.consigneeHistory(req.params.id) });
});
