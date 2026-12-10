import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import { uploadSingle } from '../../middleware/upload.middleware';
import { FIELD_PHOTO_MAX } from '../field-reports/field-report.service';
import * as c from './driver-app.controller';

/**
 * Driver app API (`/api/driver`), mounted behind requireAuth + requireDriver. Every route also checks a permission,
 * and every query is scoped to the driver's own trips. No rates, contracts or commercial data are returned.
 */
export const driverAppRouter = Router();

const view = requirePermission('driver.view_assigned_trips');
const update = requirePermission('driver.update_assigned_trip');
const canReport = requirePermission('trip.report_exception');
const canPod = requirePermission('pod.upload');
const photo = uploadSingle('photo', FIELD_PHOTO_MAX, 'That file is over 5 MB. Upload a smaller photo or PDF.');

driverAppRouter.get('/me', view, c.me);
driverAppRouter.get('/trips', view, c.trips);
driverAppRouter.get('/trips/:id', view, c.trip);
driverAppRouter.post('/trips/:id/acknowledge', update, c.acknowledge);
driverAppRouter.post('/trips/:id/steps', update, c.step);
driverAppRouter.post('/trips/:id/delivered', update, c.delivered);
driverAppRouter.post('/trips/:id/pod', canPod, photo, c.pod);
driverAppRouter.post('/trips/:id/reports', canReport, photo, c.report);
driverAppRouter.get('/trips/:id/reports/:reportId/file', view, c.reportFile);
