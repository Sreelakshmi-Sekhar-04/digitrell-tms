import { Router } from 'express';
import { requireAuth, requireCarrier } from '../middleware/auth.middleware';
import * as tripFileController from '../modules/documents/trip-file.controller';
import { carrierAssistant } from '../modules/assistant/assistant.routes';
import { carrierRouter } from '../modules/carrier/carrier.routes';

/** Carrier module: signed-in users of a carrier company only, always scoped to their company. */
export const carrierRoutes = Router();
// Driver issue photos on the carrier's own loads (before the carrier router so its 404 is not reached first).
carrierRoutes.get('/carrier/loads/:id/files/:fileId', requireAuth, requireCarrier, tripFileController.carrierFile);
carrierRoutes.use('/carrier', requireAuth, requireCarrier, carrierRouter);
carrierRoutes.use('/assistant', requireAuth, requireCarrier, carrierAssistant);
