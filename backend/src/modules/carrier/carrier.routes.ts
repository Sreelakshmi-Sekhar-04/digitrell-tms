import { Router } from 'express';
import * as carrierController from './carrier.controller';
import { carrierActivityRouter } from './activity/activity.routes';
import { ewayRouter } from '../eway/eway.routes';
import { fleetRouter } from './fleet/fleet.routes';
import { carrierInsightsRouter } from './insights/insight.routes';
import { loadsRouter } from './loads/load.routes';
import { reportsRouter } from './reports/report.routes';
import { setupRouter } from './setup/setup.routes';

/**
 * Carrier desk API (`/api/carrier`). Mounted behind requireAuth + requireCarrier, and every query is
 * scoped to the signed-in user's carrier company. The carrier never sees other carriers' quotes, the
 * shipper's budget or other carriers' scores (carrier spec §3.2).
 */
export const carrierRouter = Router();

carrierRouter.get('/me', carrierController.me);

// Phase 2: trucks and drivers; rate cards, company profile, policies, users.
carrierRouter.use(fleetRouter);
carrierRouter.use(setupRouter);
// Phase 3: loads, quotes, quote approvals and Home.
carrierRouter.use(loadsRouter);
// Phase 7: reports and export.
carrierRouter.use('/reports', reportsRouter);
carrierRouter.use('/activity', carrierActivityRouter);
// E-way bills of a load (mock provider now, a GSP later).
carrierRouter.use('/loads/:id/eway', ewayRouter);
// AI Insights on Home (read-only, this carrier's records only).
carrierRouter.use('/insights', carrierInsightsRouter);
