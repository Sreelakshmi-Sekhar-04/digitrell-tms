import { Router } from 'express';
import * as bookingController from './booking.controller';

export const bookingsRouter = Router();

/** While the form is filled in: the carriers on contract for this pickup, drop and truck type. */
bookingsRouter.get('/lane-info', bookingController.laneInfo);
/** The shipper's active contracts (rate cards), for the booking method step. */
bookingsRouter.get('/contracts', bookingController.contracts);
/** Who runs this route and has a free truck, right after pickup and drop are chosen. Read only. */
bookingsRouter.get('/route-availability', bookingController.routeAvailability);
/** Confirm step: shows exactly what will happen before anything is created. */
bookingsRouter.post('/preview', bookingController.preview);
/** Creates the booking and offers the load to the carrier with the lowest contract rate. */
bookingsRouter.post('/', bookingController.create);
/** Past shipments to repeat (?q= searches, ?limit= up to 30); cancelled and rejected ones never. */
bookingsRouter.get('/recent', bookingController.recent);
/** Pickup slots of a day at a pickup address: inside its working hours, full ones marked; read only. */
bookingsRouter.get('/slots', bookingController.pickupSlots);
/** The user's usual goods, routes and reporting time, for "Create a new shipment". */
bookingsRouter.get('/suggestions', bookingController.suggestions);
