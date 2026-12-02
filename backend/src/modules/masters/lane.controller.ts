import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import * as laneService from './lane.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await laneService.listLanes(companyOf(req)));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await laneService.createLane(companyOf(req), actorOf(req).id, bodyOf(req)));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await laneService.updateLane(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)));
});
