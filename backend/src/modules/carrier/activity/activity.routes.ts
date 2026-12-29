import { Router } from 'express';
import { CARRIER_ROLES } from '../../../constants/carrier.constants';
import { requireCarrierRole } from '../../../middleware/auth.middleware';
import * as activityController from './activity.controller';

/** Read-only carrier activity log (`/api/carrier/activity`). Drivers are refused by requireCarrier. */
export const carrierActivityRouter = Router();

carrierActivityRouter.use(requireCarrierRole([...CARRIER_ROLES]));
carrierActivityRouter.get('/', activityController.list);
carrierActivityRouter.get('/export.csv', activityController.exportCsv);
