import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware';
import * as capacityController from './capacity.controller';

/**
 * Capacity commitments of contract carriers (Master data > Capacity): per lane and vehicle, a minimum
 * and maximum per day, week or month, with what is already allocated. Anyone in the shipper can read;
 * only the Logistics Head changes them.
 */
export const capacityRouter = Router();
const logisticsHead = requireRole('LOGISTICS_HEAD');

capacityRouter.get('/', capacityController.list);
capacityRouter.get('/monthly-totals', capacityController.monthly);
capacityRouter.post('/', logisticsHead, capacityController.create);
capacityRouter.put('/:id', logisticsHead, capacityController.update);
capacityRouter.delete('/:id', logisticsHead, capacityController.remove);
