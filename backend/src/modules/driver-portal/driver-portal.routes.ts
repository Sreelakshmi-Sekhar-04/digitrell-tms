import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import { uploadMany, uploadSingle } from '../../middleware/upload.middleware';
import { TRIP_FILE_MAX } from '../documents/trip-file.service';
import { POD_PAGE_MAX_FILE, POD_PAGE_MAX_FILES } from '../documents/pod-page.service';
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
const podPages = uploadMany(
  'files',
  POD_PAGE_MAX_FILE,
  POD_PAGE_MAX_FILES,
  'A page is over 5 MB. Take a smaller photo or choose a PDF.',
  'photo',
);
const canSubmitExpense = requirePermission('expense.submit');
const receipt = uploadSingle('receipt', TRIP_FILE_MAX, 'That receipt is over 5 MB. Take a smaller photo or choose a PDF.');
const photo = uploadSingle('photo', TRIP_FILE_MAX, 'That photo is over 5 MB. Take a smaller photo or choose a PDF.');

driverPortalRouter.get('/home', canView, controller.home);
driverPortalRouter.get('/trips', canView, controller.trips);
driverPortalRouter.get('/trips/:id', canView, controller.trip);
driverPortalRouter.post('/trips/:id/steps', canUpdate, photo, controller.step);
driverPortalRouter.post('/trips/:id/pod', canPod, podPages, controller.pod);
driverPortalRouter.get('/trips/:id/pod/pages/:fileId', canView, controller.podPage);
driverPortalRouter.get('/trips/:id/pod/photo', canView, controller.podPhoto);
driverPortalRouter.post('/trips/:id/issues', canReport, photo, controller.issue);
driverPortalRouter.get('/trips/:id/files/:fileId', canView, controller.file);
driverPortalRouter.get('/profile', controller.profile);
driverPortalRouter.get('/trips/:id/expenses', canView, controller.expenses);
driverPortalRouter.post('/trips/:id/expenses', canSubmitExpense, receipt, controller.addExpense);
driverPortalRouter.get('/trips/:id/expenses/:expenseId/receipt', canView, controller.expenseReceipt);
