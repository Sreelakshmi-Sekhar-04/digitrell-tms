import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware';
import * as rateCardController from './rate-card.controller';

/**
 * Rate cards: the freight a carrier has agreed with this shipper, one line per city pair and truck
 * type. They are a reference shown at booking and next to quotes; nothing is priced or awarded
 * from them automatically.
 */
export const rateCardsRouter = Router();
const logisticsHead = requireRole('LOGISTICS_HEAD');

rateCardsRouter.get('/', rateCardController.list);
rateCardsRouter.get('/:carrierId', rateCardController.get);
/** Creates or replaces a carrier's rate card (header and every line) in one step. */
rateCardsRouter.put('/:carrierId', logisticsHead, rateCardController.save);
rateCardsRouter.delete('/:carrierId', logisticsHead, rateCardController.remove);
