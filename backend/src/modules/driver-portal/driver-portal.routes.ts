import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import { uploadSingle } from '../../middleware/upload.middleware';
import { TRIP_FILE_MAX } from '../documents/trip-file.service';
import * as controller from './driver-portal.controller';

/**
 * Driver portal API (`/api/driver`), behind requireAuth + requireDriver. Every route works only on the trips the
 * signed-in driver is the current driver of; another trip's id answers 404.
 */
export const driverPortalRouter = Router();

const canView = requirePermission('driver.view_assigned_trips');
const canUpdate = requirePermission('driver.update_assigned_trip');
const canReport = requirePermission('trip.report_exception');
const canPod = requirePermission('pod.upload');
const photo = uploadSingle('photo', TRIP_FILE_MAX, 'That photo is over 5 MB. Take a smaller photo or choose a PDF.');

driverPortalRouter.get('/home', canView, controller.home);
driverPortalRouter.get('/trips', canView, controller.trips);
driverPortalRouter.get('/trips/:id', canView, controller.trip);
driverPortalRouter.post('/trips/:id/steps', canUpdate, controller.step);
driverPortalRouter.post('/trips/:id/pod', canPod, photo, controller.pod);
driverPortalRouter.get('/trips/:id/pod/photo', canView, controller.podPhoto);
driverPortalRouter.post('/trips/:id/issues', canReport, photo, controller.issue);
driverPortalRouter.get('/trips/:id/files/:fileId', canView, controller.file);
driverPortalRouter.get('/profile', controller.profile);
