import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import * as addressService from './address.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await addressService.listAddresses(companyOf(req), req.query.includeInactive === 'true'));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await addressService.createAddress(companyOf(req), actorOf(req).id, bodyOf(req)));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await addressService.updateAddress(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)));
});
