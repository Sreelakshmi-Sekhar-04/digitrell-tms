import { Router } from 'express';
import { requireAuth, requireShipper } from '../middleware/auth.middleware';
import { addressesRouter } from '../modules/masters/address.routes';
import { carriersRouter } from '../modules/masters/carrier.routes';
import { lanesRouter } from '../modules/masters/lane.routes';
import { rateCardsRouter } from '../modules/masters/rate-card.routes';
import { usersRouter } from '../modules/users/user.routes';
import { profileRouter } from '../modules/users/profile.routes';
import { policiesRouter } from '../modules/policies/policy.routes';
import { bookingsRouter } from '../modules/trips/booking.routes';
import { tripsRouter } from '../modules/trips/trip.routes';
import { approvalsRouter } from '../modules/approvals/approval.routes';
import { insightsRouter } from '../modules/insights/insight.routes';
import { activityRouter } from '../modules/activity/activity.routes';

/**
 * Shipper module: signed-in users of a shipper company only, always scoped to their company.
 * The guard is applied per path (not router-wide) so unknown /api paths still reach the 404 handler.
 */
export const shipperRoutes = Router();
const shipper = [requireAuth, requireShipper];

shipperRoutes.use('/addresses', shipper, addressesRouter);
shipperRoutes.use('/carriers', shipper, carriersRouter);
shipperRoutes.use('/lanes', shipper, lanesRouter);
shipperRoutes.use('/rate-cards', shipper, rateCardsRouter);
shipperRoutes.use('/users', shipper, usersRouter);
shipperRoutes.use('/policies', shipper, policiesRouter);
shipperRoutes.use('/bookings', shipper, bookingsRouter);
shipperRoutes.use('/trips', shipper, tripsRouter);
shipperRoutes.use('/approvals', shipper, approvalsRouter);
shipperRoutes.use('/insights', shipper, insightsRouter);
shipperRoutes.use('/activity', shipper, activityRouter);
shipperRoutes.use('/profile', shipper, profileRouter);
