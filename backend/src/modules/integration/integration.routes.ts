import { Router } from 'express';
import * as integrationController from './integration.controller';
import { requireKey } from './integration.middleware';

/**
 * TEST AND DEMO TOOLS that play the carrier side for the e2e suite and the demo loader.
 * Not mounted in production (routes/index.ts): real carriers and drivers use /api/carrier and /api/driver.
 * Protected by a shared key in the `X-Integration-Key` header.
 */
export const integrationRouter = Router();

integrationRouter.use(requireKey);

// Carrier agent: accept or pass an offer
integrationRouter.post('/quotes', integrationController.quote);

// Test tools (non-production only)
integrationRouter.post('/trips/:number/expire-quotes', integrationController.expireQuotes);
integrationRouter.post('/trips/:number/age-award', integrationController.ageAward);

// Carrier module, driver, receiver and POD agents
integrationRouter.post('/trips/:number/truck', integrationController.truck);
integrationRouter.post('/trips/:number/events', integrationController.event);
integrationRouter.post('/trips/:number/delivered', integrationController.delivered);
integrationRouter.post('/trips/:number/pod', integrationController.pod);
integrationRouter.post('/claims/:number/response', integrationController.claimResponse);
integrationRouter.post('/trips/:number/invoice', integrationController.invoice);

// Exceptions: a problem on the road, the fix, and back on the road
integrationRouter.post('/trips/:number/exceptions', integrationController.exception);
integrationRouter.post('/exceptions/:id/proposal', integrationController.proposal);
integrationRouter.post('/exceptions/:id/resolve', integrationController.resolve);
