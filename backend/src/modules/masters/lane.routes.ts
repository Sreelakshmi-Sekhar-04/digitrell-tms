import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware';
import * as laneController from './lane.controller';

export const lanesRouter = Router();
const logisticsHead = requireRole('LOGISTICS_HEAD');

lanesRouter.get('/', laneController.list);
lanesRouter.post('/', logisticsHead, laneController.create);
lanesRouter.patch('/:id', logisticsHead, laneController.update);
