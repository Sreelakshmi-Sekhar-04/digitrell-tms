import { asyncHandler } from '../../utils/async-handler';
import { bodyOf, companyOf } from '../../utils/request.utils';
import { roleActorOf } from '../trips/trip.utils';
import * as approvalService from './approval.service';

export const list = asyncHandler(async (req, res) => {
  const items = await approvalService.listApprovals(companyOf(req));
  res.json({ approvals: items, count: items.length });
});

export const approve = asyncHandler(async (req, res) => {
  await approvalService.approve(req.params.id, companyOf(req), roleActorOf(req));
  res.json({ ok: true });
});

export const reject = asyncHandler(async (req, res) => {
  await approvalService.reject(req.params.id, companyOf(req), roleActorOf(req), bodyOf(req));
  res.json({ ok: true });
});
