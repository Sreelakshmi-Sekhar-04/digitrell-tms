import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { notificationsRouter } from '../modules/notifications/notification.routes';
import { integrationRouter } from '../modules/integration/integration.routes';
import { notFoundHandler } from '../middleware/error.middleware';
import { publicRoutes } from './public.routes';
import { shipperRoutes } from './shipper.routes';
import { carrierRoutes } from './carrier.routes';

/** Every API route, mounted under /api by app.ts. */
export const apiRoutes = Router();

apiRoutes.use(publicRoutes);
apiRoutes.use(shipperRoutes);
apiRoutes.use(carrierRoutes);

// The bell: any signed-in user, rows scoped to their own user and company (shipper and carrier alike).
apiRoutes.use('/notifications', requireAuth, notificationsRouter);

// Stand-ins for modules not built yet and test tools. Key-protected.
apiRoutes.use('/integration', integrationRouter);

apiRoutes.use(notFoundHandler);
