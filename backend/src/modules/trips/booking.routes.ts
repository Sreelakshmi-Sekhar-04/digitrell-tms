import { Router } from 'express';
import * as bookingController from './booking.controller';

export const bookingsRouter = Router();

/** While the form is filled in: the carriers on contract for this pickup, drop and truck type. */
bookingsRouter.get('/lane-info', bookingController.laneInfo);
/** Confirm step: shows exactly what will happen before anything is created. */
bookingsRouter.post('/preview', bookingController.preview);
/** Creates the booking and offers the load to the carrier with the lowest contract rate. */
bookingsRouter.post('/', bookingController.create);
/** Last distinct shipments, for "Repeat a recent shipment". */
bookingsRouter.get('/recent', bookingController.recent);
