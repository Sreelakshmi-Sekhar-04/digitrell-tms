import { Router } from 'express';
import * as insightController from './insight.controller';

/** Home dashboard and Reports (BRD §3.1 Reports: spend vs budget, on-time, POD speed, carrier scorecards). */
export const insightsRouter = Router();

insightsRouter.get('/dashboard', insightController.dashboard);
insightsRouter.get('/reports', insightController.reports);
insightsRouter.get('/ai', insightController.aiInsightsHandler);
insightsRouter.post('/ask', insightController.aiAskHandler);
insightsRouter.get('/scorecard', insightController.scorecard);
insightsRouter.get('/reports/trips.csv', insightController.tripsCsv);
