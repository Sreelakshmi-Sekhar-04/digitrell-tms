import { Router } from 'express';
import * as integrationController from './integration.controller';
import { requireKey } from './integration.middleware';

/**
 * INTEGRATION POINTS for modules that are not built yet (carrier quote agent, test tools).
 * Not used by the shipper web app. Protected by a shared key in the `X-Integration-Key` header.
 * Replace these with the real carrier module when it exists.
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
