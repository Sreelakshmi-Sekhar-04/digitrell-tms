import { Router } from 'express';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth.middleware';
import { notificationsRouter } from '../modules/notifications/notification.routes';
import { integrationRouter } from '../modules/integration/integration.routes';
import { notFoundHandler } from '../middleware/error.middleware';
import { publicRoutes } from './public.routes';
import { shipperRoutes } from './shipper.routes';
import { carrierRoutes } from './carrier.routes';
import { loadVehicleMasters } from '../modules/masters/vehicle-type.service';
import { vehicleTypesRouter } from '../modules/masters/vehicle-type.routes';
import { platformRouter } from '../modules/platform/platform.routes';

/** Every API route, mounted under /api by app.ts. */
export const apiRoutes = Router();

// Truck and body type lists, kept fresh in memory for the validators.
apiRoutes.use(loadVehicleMasters);

apiRoutes.use(publicRoutes);
// DigitRell staff admin (docs/admin): its own sessions; tenant tokens are refused there and staff tokens everywhere else.
apiRoutes.use('/platform', platformRouter);
apiRoutes.use(shipperRoutes);
apiRoutes.use(carrierRoutes);

// The bell: any signed-in user, rows scoped to their own user and company (shipper and carrier alike).
apiRoutes.use('/notifications', requireAuth, notificationsRouter);

// Truck type and body type master data for dropdowns: any signed-in user.
apiRoutes.use('/vehicle-types', requireAuth, vehicleTypesRouter);

// Test and demo stand-ins for the carrier side. Key-protected, and never mounted in production.
if (!env.isProduction) apiRoutes.use('/integration', integrationRouter);

apiRoutes.use(notFoundHandler);
