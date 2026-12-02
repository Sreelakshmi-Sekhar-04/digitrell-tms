import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import * as rateCardService from './rate-card.service';

export const list = asyncHandler(async (req, res) => {
  const carrierId = req.query.carrierId ? String(req.query.carrierId) : undefined;
  res.json(await rateCardService.listRateCards(companyOf(req), carrierId));
});

export const get = asyncHandler(async (req, res) => {
  res.json(await rateCardService.getRateCard(companyOf(req), req.params.carrierId));
});

export const save = asyncHandler(async (req, res) => {
  const { status, body } = await rateCardService.saveRateCard(
    companyOf(req),
    actorOf(req).id,
    req.params.carrierId,
    bodyOf(req),
  );
  res.status(status).json(body);
});

export const remove = asyncHandler(async (req, res) => {
  await rateCardService.deleteRateCard(companyOf(req), actorOf(req).id, req.params.carrierId);
  res.status(204).end();
});
