import { Router } from 'express';
import * as insightController from './insight.controller';

/** AI Insights for the carrier Home: wording over figures computed from this carrier's own records. */
export const carrierInsightsRouter = Router();

carrierInsightsRouter.get('/ai', insightController.aiInsightsHandler);
carrierInsightsRouter.post('/ask', insightController.aiAskHandler);
