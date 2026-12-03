import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import * as carrierService from './carrier.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await carrierService.listCarriers(companyOf(req)));
});

export const get = asyncHandler(async (req, res) => {
  res.json(await carrierService.getCarrier(companyOf(req), req.params.id));
});

export const add = asyncHandler(async (req, res) => {
  res.status(201).json(await carrierService.addCarrier(companyOf(req), actorOf(req).id, bodyOf(req)));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await carrierService.updateCarrier(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)));
});
