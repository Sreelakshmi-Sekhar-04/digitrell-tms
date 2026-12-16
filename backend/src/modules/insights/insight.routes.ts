import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware';
import * as insightController from './insight.controller';
import { feedHandlers } from './insight-feed.controller';
import { detectShipperInsights, SHIPPER_WORDING_PROMPT } from './insight-detectors';

/** Home dashboard and Reports (BRD §3.1 Reports: spend vs budget, on-time, POD speed, carrier scorecards). */
export const insightsRouter = Router();

insightsRouter.get('/dashboard', insightController.dashboard);
insightsRouter.get('/home', insightController.home);
insightsRouter.get('/reports', insightController.reports);
insightsRouter.get('/intelligence', insightController.intelligence);
insightsRouter.get('/ai', insightController.aiInsightsHandler);
insightsRouter.post('/ask', insightController.aiAskHandler);
insightsRouter.post('/trips/:tripId/remind-carrier', insightController.remindCarrierHandler);
insightsRouter.post('/trips/:tripId/ask-reason', insightController.askReasonHandler);
insightsRouter.post('/carriers/:carrierId/rate-request', requireRole('LOGISTICS_HEAD'), insightController.rateRequestHandler);
insightsRouter.get('/scorecard', insightController.scorecard);
insightsRouter.get('/reports/trips.csv', insightController.tripsCsv);

// Detected insights with their lifecycle (new, acknowledged, resolved, recurring).
const feed = feedHandlers('SHIPPER', detectShipperInsights, SHIPPER_WORDING_PROMPT);
insightsRouter.get('/feed', feed.feed);
insightsRouter.get('/history', feed.history);
insightsRouter.post('/records/:id/acknowledge', feed.acknowledge);
