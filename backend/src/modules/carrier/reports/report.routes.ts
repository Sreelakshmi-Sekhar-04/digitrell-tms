import { Router } from 'express';
import { CARRIER_ROLES } from '../../../constants/carrier.constants';
import { requireCarrierRole } from '../../../middleware/auth.middleware';
import * as reportController from './report.controller';

/**
 * Carrier Reports (`/api/carrier/reports`). Owner, traffic manager and accounts may view (plan §2); all three already
 * see trip cost and margin on the rate cards. Accounts gets money figures only. Drivers are refused by requireCarrier.
 */
export const reportsRouter = Router();

reportsRouter.use(requireCarrierRole([...CARRIER_ROLES]));
reportsRouter.get('/', reportController.report);
reportsRouter.get('/export.csv', reportController.exportCsv);
