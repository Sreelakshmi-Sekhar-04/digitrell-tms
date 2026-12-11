import { Router } from 'express';
import { requireAuth, requirePermission, requireShipper } from '../middleware/auth.middleware';
import { consigneesRouter } from '../modules/consignees/consignee.routes';
import * as consigneeController from '../modules/consignees/consignee.controller';
import * as lrController from '../modules/documents/lr.controller';
import * as tripFileController from '../modules/documents/trip-file.controller';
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
import { bulkRouter } from '../lib/bulk';
import { addressesBulk } from '../modules/masters/address.bulk';
import { carriersBulk } from '../modules/masters/carrier.bulk';
import { lanesBulk } from '../modules/masters/lane.bulk';
import { rateCardsBulk } from '../modules/masters/rate-card.bulk';
import { bookingsBulk } from '../modules/trips/booking.bulk';
import { activityRouter } from '../modules/activity/activity.routes';
import { shipperAssistant } from '../modules/assistant/assistant.routes';

/**
 * Shipper module: signed-in users of a shipper company only, always scoped to their company.
 * The guard is applied per path (not router-wide) so unknown /api paths still reach the 404 handler.
 */
export const shipperRoutes = Router();
const shipper = [requireAuth, requireShipper];

// Bulk upload for each creation screen (docs/shipper/BULK_UPLOAD.md). Mounted before the
// resource routers so `/bulk/...` is never read as a record id.
shipperRoutes.use('/addresses/bulk', shipper, bulkRouter(addressesBulk));
shipperRoutes.use('/carriers/bulk', shipper, bulkRouter(carriersBulk));
shipperRoutes.use('/rate-cards/bulk', shipper, bulkRouter(rateCardsBulk));
shipperRoutes.use('/lanes/bulk', shipper, bulkRouter(lanesBulk));
shipperRoutes.use('/bookings/bulk', shipper, bulkRouter(bookingsBulk));

shipperRoutes.use('/addresses', shipper, addressesRouter);
shipperRoutes.use('/carriers', shipper, carriersRouter);
shipperRoutes.use('/lanes', shipper, lanesRouter);
shipperRoutes.use('/rate-cards', shipper, rateCardsRouter);
shipperRoutes.use('/users', shipper, usersRouter);
shipperRoutes.use('/policies', shipper, policiesRouter);
shipperRoutes.use('/consignees', shipper, consigneesRouter);
// The shipment's receiving party: set, change (with a reason) or clear; every change is in the history.
shipperRoutes.put(
  '/trips/:id/consignee',
  shipper,
  requirePermission('shipment.assign_consignee', 'Your role cannot change the consignee of a shipment.'),
  consigneeController.assignToTrip,
);
// Photos the driver and consignee attached (issue photos, receipt photos).
shipperRoutes.get('/trips/:id/files/:fileId', shipper, tripFileController.shipperFile);
// The LR of the shipment, read only: state, history and the PDF (the shipper owns the shipment).
shipperRoutes.get('/trips/:id/lr', shipper, requirePermission('lr.view', 'Your role cannot view the LR.'), lrController.shipperOverview);
shipperRoutes.get('/trips/:id/lr/pdf', shipper, requirePermission('lr.view', 'Your role cannot view the LR.'), lrController.shipperPdf);
shipperRoutes.use('/bookings', shipper, bookingsRouter);
shipperRoutes.use('/trips', shipper, tripsRouter);
shipperRoutes.use('/approvals', shipper, approvalsRouter);
shipperRoutes.use('/insights', shipper, insightsRouter);
shipperRoutes.use('/activity', shipper, activityRouter);
shipperRoutes.use('/profile', shipper, profileRouter);
// Shipper users get the shipper assistant; a carrier user falls through to the carrier mount.
shipperRoutes.use('/assistant', requireAuth, shipperAssistant);
