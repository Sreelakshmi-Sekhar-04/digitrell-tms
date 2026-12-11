import { Router } from 'express';
import { requireAuth, requireConsignee, requireDriver } from '../middleware/auth.middleware';
import { driverPortalRouter } from '../modules/driver-portal/driver-portal.routes';
import { consigneePortalRouter } from '../modules/consignee-portal/consignee-portal.routes';

/** Driver and consignee portals: their own logins only, never the shipper or carrier workspace. */
export const portalRoutes = Router();
portalRoutes.use('/driver', requireAuth, requireDriver, driverPortalRouter);
portalRoutes.use('/consignee', requireAuth, requireConsignee, consigneePortalRouter);
