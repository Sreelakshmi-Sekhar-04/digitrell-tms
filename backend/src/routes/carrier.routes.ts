import { Router } from 'express';
import { requireAuth, requireCarrier } from '../middleware/auth.middleware';
import { carrierRouter } from '../modules/carrier/carrier.routes';

/** Carrier module: signed-in users of a carrier company only, always scoped to their company. */
export const carrierRoutes = Router();
carrierRoutes.use('/carrier', requireAuth, requireCarrier, carrierRouter);
