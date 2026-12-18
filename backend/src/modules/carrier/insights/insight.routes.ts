import { Router } from 'express';
import * as insightController from './insight.controller';
import { feedHandlers } from '../../insights/insight-feed.controller';
import { CARRIER_WORDING_PROMPT, detectCarrierInsights } from './insight-detectors';

/** AI Insights for the carrier Home: wording over figures computed from this carrier's own records. */
export const carrierInsightsRouter = Router();

carrierInsightsRouter.get('/intelligence', insightController.intelligence);
carrierInsightsRouter.get('/ai', insightController.aiInsightsHandler);
carrierInsightsRouter.post('/ask', insightController.aiAskHandler);
carrierInsightsRouter.get('/overdue-invoices', insightController.overdueInvoicesHandler);

// Detected insights with their lifecycle (new, acknowledged, resolved, recurring).
const feed = feedHandlers('CARRIER', detectCarrierInsights, CARRIER_WORDING_PROMPT);
carrierInsightsRouter.get('/feed', feed.feed);
carrierInsightsRouter.get('/history', feed.history);
carrierInsightsRouter.post('/records/:id/acknowledge', feed.acknowledge);
