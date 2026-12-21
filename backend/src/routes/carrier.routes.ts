import { Router } from 'express';
import { requireAuth, requireCarrier, requireDriver } from '../middleware/auth.middleware';
import { carrierAssistant } from '../modules/assistant/assistant.routes';
import { carrierRouter } from '../modules/carrier/carrier.routes';
import { driverRouter } from '../modules/driver/driver.routes';

/** Carrier module: signed-in users of a carrier company only, always scoped to their company. */
export const carrierRoutes = Router();
carrierRoutes.use('/carrier', requireAuth, requireCarrier, carrierRouter);
// Driver app: a DRIVER login sees and updates only its own assigned trips.
carrierRoutes.use('/driver', requireAuth, requireDriver, driverRouter);
carrierRoutes.use('/assistant', requireAuth, requireCarrier, carrierAssistant);
