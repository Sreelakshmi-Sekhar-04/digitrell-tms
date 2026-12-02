import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { readRate } from './rate-card.validation';
import * as rateCardService from './rate-card.service';

export const shippers = asyncHandler(async (req, res) => {
  res.json({ shippers: await rateCardService.myShippers(companyOf(req)) });
});

export const list = asyncHandler(async (req, res) => {
  res.json({ rateCards: await rateCardService.listRateCards(companyOf(req), req.query.includeInactive === 'true') });
});

export const create = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const data = await readRate(bodyOf(req), false, (id) => rateCardService.worksWithShipper(carrierId, id));
  res.status(201).json({ rateCard: await rateCardService.createRateCard(carrierId, actorOf(req).id, data) });
});

export const update = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const existing = await rateCardService.loadRateCard(req.params.id, carrierId);
  const data = await readRate(bodyOf(req), true, (id) => rateCardService.worksWithShipper(carrierId, id), existing);
  res.json({ rateCard: await rateCardService.updateRateCard(carrierId, actorOf(req).id, existing, data) });
});
