import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { notificationsRouter } from '../modules/notifications/notification.routes';
import { integrationRouter } from '../modules/integration/integration.routes';
import { notFoundHandler } from '../middleware/error.middleware';
import { publicRoutes } from './public.routes';
import { shipperRoutes } from './shipper.routes';
import { carrierRoutes } from './carrier.routes';
import { portalRoutes } from './portal.routes';
import { loadVehicleMasters } from '../modules/masters/vehicle-type.service';
import { vehicleTypesRouter } from '../modules/masters/vehicle-type.routes';

/** Every API route, mounted under /api by app.ts. */
export const apiRoutes = Router();

// Truck and body type lists, kept fresh in memory for the validators.
apiRoutes.use(loadVehicleMasters);

apiRoutes.use(publicRoutes);
apiRoutes.use(shipperRoutes);
apiRoutes.use(carrierRoutes);
apiRoutes.use(portalRoutes);

// The bell: any signed-in user, rows scoped to their own user and company (shipper and carrier alike).
apiRoutes.use('/notifications', requireAuth, notificationsRouter);

// Truck type and body type master data for dropdowns: any signed-in user.
apiRoutes.use('/vehicle-types', requireAuth, vehicleTypesRouter);

// Stand-ins for modules not built yet and test tools. Key-protected.
apiRoutes.use('/integration', integrationRouter);

apiRoutes.use(notFoundHandler);
