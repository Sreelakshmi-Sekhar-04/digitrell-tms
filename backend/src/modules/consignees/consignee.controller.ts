import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import { grantConsigneeAccess, revokeConsigneeAccess } from '../users/portal-access.service';
import * as service from './consignee.service';
import * as parts from './consignee-location.service';
import { parseConsignee, parseConsigneeChoice, parseContact, parseLocation } from './consignee.validation';

export const list = asyncHandler(async (req, res) => {
  const consignees = await service.listConsignees(
    companyOf(req),
    String(req.query.q ?? ''),
    // `status` = active | inactive | all; the older includeInactive=true flag still means all.
    req.query.status === 'inactive' || req.query.status === 'all'
      ? req.query.status
      : req.query.includeInactive === 'true'
        ? 'all'
        : 'active',
  );
  res.json({ consignees });
});

export const detail = asyncHandler(async (req, res) => {
  res.json({ consignee: await service.consigneeDetail(req.params.id, companyOf(req)) });
});

export const create = asyncHandler(async (req, res) => {
  const data = parseConsignee(bodyOf(req), false);
  res.status(201).json(await service.createConsignee(companyOf(req), actorOf(req).id, data));
});

export const update = asyncHandler(async (req, res) => {
  const existing = await service.loadConsignee(req.params.id, companyOf(req));
  const data = parseConsignee(bodyOf(req), true);
  res.json(await service.updateConsignee(companyOf(req), actorOf(req).id, existing, data));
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
  const { consigneeId, reason, locationId, contactId } = parseConsigneeChoice(bodyOf(req));
  const r = await service.assignConsignee(req.params.id, companyOf(req), actorOf(req).id, consigneeId, reason, {
    locationId,
    contactId,
  });
  res.json({ ok: true, ...r, history: await service.consigneeHistory(req.params.id) });
});

const ids = (req: { params: Record<string, string> }) => [req.params.id, req.params.itemId] as const;

export const addLocation = asyncHandler(async (req, res) => {
  const d = parseLocation(bodyOf(req), false);
  res.status(201).json({ location: await parts.addLocation(companyOf(req), actorOf(req).id, req.params.id, d) });
});
export const updateLocation = asyncHandler(async (req, res) => {
  const d = parseLocation(bodyOf(req), true);
  const [id, itemId] = ids(req);
  res.json({ location: await parts.updateLocation(companyOf(req), actorOf(req).id, id, itemId, d) });
});
export const deactivateLocation = asyncHandler(async (req, res) => {
  const [id, itemId] = ids(req);
  res.json({ location: await parts.deactivateLocation(companyOf(req), actorOf(req).id, id, itemId) });
});

export const addContact = asyncHandler(async (req, res) => {
  const d = parseContact(bodyOf(req), false);
  res.status(201).json({ contact: await parts.addContact(companyOf(req), actorOf(req).id, req.params.id, d) });
});
export const updateContact = asyncHandler(async (req, res) => {
  const d = parseContact(bodyOf(req), true);
  const [id, itemId] = ids(req);
  res.json({ contact: await parts.updateContact(companyOf(req), actorOf(req).id, id, itemId, d) });
});
export const deactivateContact = asyncHandler(async (req, res) => {
  const [id, itemId] = ids(req);
  res.json({ contact: await parts.deactivateContact(companyOf(req), actorOf(req).id, id, itemId) });
});
