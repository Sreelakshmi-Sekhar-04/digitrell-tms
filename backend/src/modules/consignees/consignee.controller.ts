import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import * as service from './consignee.service';

export const list = asyncHandler(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
  res.json(await service.listConsignees(companyOf(req), q, req.query.includeInactive === 'true'));
});

export const detail = asyncHandler(async (req, res) => {
  res.json(await service.getConsignee(companyOf(req), req.params.id));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await service.createConsignee(companyOf(req), actorOf(req), bodyOf(req)));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await service.updateConsignee(companyOf(req), actorOf(req), req.params.id, bodyOf(req)));
});

export const enableLogin = asyncHandler(async (req, res) => {
  res.json(await service.enableLogin(companyOf(req), actorOf(req), req.params.id, bodyOf(req)));
});

export const revokeLogin = asyncHandler(async (req, res) => {
  res.json(await service.revokeLogin(companyOf(req), actorOf(req), req.params.id));
});
