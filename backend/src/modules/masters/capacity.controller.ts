import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import * as capacityService from './capacity.service';

export const list = asyncHandler(async (req, res) => {
  res.json(
    await capacityService.listCommitments(companyOf(req), {
      carrierId: req.query.carrierId ? String(req.query.carrierId) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
    }),
  );
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await capacityService.createCommitment(companyOf(req), actorOf(req).id, bodyOf(req)));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await capacityService.updateCommitment(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)));
});

export const remove = asyncHandler(async (req, res) => {
  await capacityService.deleteCommitment(companyOf(req), actorOf(req).id, req.params.id);
  res.status(204).end();
});

export const monthly = asyncHandler(async (req, res) => {
  res.json(await capacityService.listMonthlyTotals(companyOf(req), req.query.date ? String(req.query.date) : undefined));
});
