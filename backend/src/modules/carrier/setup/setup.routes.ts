import { Router } from 'express';
import { requireCarrierRole, requirePermission } from '../../../middleware/auth.middleware';
import * as policyController from './policy.controller';
import * as profileController from './profile.controller';
import * as rateCardController from './rate-card.controller';
import * as userController from './user.controller';

/**
 * Carrier setup: rate cards, company profile, policies and users (carrier spec C3, §3.2).
 * Everyone in the carrier can view; only the owner changes these.
 */
export const setupRouter = Router();

const ownerOnly = requireCarrierRole(['OWNER'], 'Only the owner can change this. Ask them to make the change.');

// Shippers this carrier works for
setupRouter.get('/shippers', rateCardController.shippers);

// Rate cards
setupRouter.get('/rate-cards', rateCardController.list);
setupRouter.post('/rate-cards', ownerOnly, rateCardController.create);
setupRouter.patch('/rate-cards/:id', ownerOnly, rateCardController.update);

// Company profile
setupRouter.get('/profile', profileController.getProfile);
setupRouter.put('/profile', ownerOnly, profileController.updateProfile);

// LR series (the carrier numbers its own lorry receipts)
setupRouter.get('/lr-series', profileController.getLrSeries);
setupRouter.put('/lr-series', requirePermission('lr.manage', 'Only the owner or traffic manager can change LR settings.'), profileController.saveLrSeries);

// Policies
setupRouter.get('/policies', policyController.get);
setupRouter.put('/policies', ownerOnly, policyController.update);

// Users and roles
setupRouter.get('/users', userController.list);
setupRouter.post('/users', ownerOnly, userController.invite);
setupRouter.patch('/users/:id', ownerOnly, userController.update);
