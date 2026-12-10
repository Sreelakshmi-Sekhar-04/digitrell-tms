import { Router } from 'express';
import { requireAuth, requireConsignee, requireDriver } from '../middleware/auth.middleware';
import { driverAppRouter } from '../modules/driver-app/driver-app.routes';
import { consigneeAppRouter } from '../modules/consignee-app/consignee-app.routes';

/**
 * Field apps: the driver app (`/api/driver`, DRIVER logins of a carrier) and the consignee app (`/api/consignee`,
 * CONSIGNEE logins of a shipper). Each guard re-reads the linked Driver or Consignee on every request, so a
 * deactivated record or a revoked login loses access at once.
 */
export const portalRoutes = Router();
portalRoutes.use('/driver', requireAuth, requireDriver, driverAppRouter);
portalRoutes.use('/consignee', requireAuth, requireConsignee, consigneeAppRouter);
