import { Router } from 'express';
import { requireCarrierRole } from '../../../middleware/auth.middleware';
import { uploadSingle } from '../../../middleware/upload.middleware';
import * as driverController from './driver.controller';
import * as requestController from './driver-request.controller';
import { MAX_FILE } from './fleet.constants';
import * as truckController from './truck.controller';

/**
 * Fleet: trucks and drivers (carrier spec C5, C6). Everyone in the carrier can view; the Traffic
 * Manager adds and edits. Documents are typed from the papers until VAHAN / SARATHI access exists.
 */
export const fleetRouter = Router();

const canEditFleet = requireCarrierRole(['TRAFFIC_MANAGER'], 'Only the traffic manager can change trucks and drivers.');
const canApproveUpi = requireCarrierRole(
  ['TRAFFIC_MANAGER', 'OWNER'],
  'Only the traffic manager or owner can approve a UPI change.',
);
const canRejectUpi = requireCarrierRole(
  ['TRAFFIC_MANAGER', 'OWNER'],
  'Only the traffic manager or owner can reject a UPI change.',
);
const canVerifyUpi = requireCarrierRole(['TRAFFIC_MANAGER', 'OWNER', 'ACCOUNTS'], 'Your role cannot verify a UPI ID.');
const docUpload = uploadSingle('file', MAX_FILE, 'That file is over 5 MB. Upload a smaller photo or PDF.');

// Trucks
fleetRouter.get('/trucks', truckController.list);
fleetRouter.post('/trucks', canEditFleet, truckController.create);
fleetRouter.patch('/trucks/:id', canEditFleet, truckController.update);

// Truck paper uploads (photo or PDF of RC, insurance, permit, fitness, PUC)
fleetRouter.post('/trucks/:id/documents/:docKey', canEditFleet, docUpload, truckController.uploadDocument);
fleetRouter.get('/trucks/:id/documents/:docKey/file', truckController.documentFile);
fleetRouter.delete('/trucks/:id/documents/:docKey', canEditFleet, truckController.removeDocument);

// Drivers; a UPI change needs a second person to approve (maker-checker)
fleetRouter.get('/drivers', driverController.list);
fleetRouter.post('/drivers', canEditFleet, driverController.create);
fleetRouter.patch('/drivers/:id', canEditFleet, driverController.update);
fleetRouter.post('/drivers/:id/upi/approve', canApproveUpi, driverController.approveUpi);
fleetRouter.post('/drivers/:id/upi/reject', canRejectUpi, driverController.rejectUpi);
fleetRouter.post('/drivers/:id/upi/verify', canVerifyUpi, driverController.verifyUpi);

// Driver app login: a one-time link where the driver sets a password (owner or traffic manager)
fleetRouter.post(
  '/drivers/:id/invite',
  requireCarrierRole(['OWNER', 'TRAFFIC_MANAGER'], 'Only the owner or traffic manager can invite a driver to the app.'),
  driverController.invite,
);

// Availability by date: trucks and drivers, free or busy (own company only; everyone in the carrier can view)
fleetRouter.get('/fleet/availability', truckController.availability);

// Driver leave (days away): everyone in the carrier can view; the traffic manager adds and cancels
fleetRouter.get('/fleet/drivers/:id/leave', driverController.listLeave);
fleetRouter.post('/fleet/drivers/:id/leave', canEditFleet, driverController.addLeave);
fleetRouter.delete('/fleet/drivers/:id/leave/:leaveId', canEditFleet, driverController.cancelLeave);

// What drivers ask for in the app. Pay per trip: owner, accounts or traffic manager. Decisions are checked in the service.
const canSetPay = requireCarrierRole(['OWNER', 'ACCOUNTS', 'TRAFFIC_MANAGER'], 'Only the owner, accounts or traffic manager can set trip pay.');
const canDecideLeave = requireCarrierRole(['OWNER', 'TRAFFIC_MANAGER'], 'Only the owner or traffic manager can decide leave.');
const canDecideExpense = requireCarrierRole(['OWNER', 'ACCOUNTS'], 'Only the owner or accounts can decide driver expenses.');
fleetRouter.patch('/fleet/drivers/:id/allowance', canSetPay, requestController.setAllowance);
fleetRouter.get('/drivers/:id/licence/file', requestController.licenceFile);
fleetRouter.get('/driver-expenses', requestController.listExpenses);
fleetRouter.post('/driver-expenses/:id/decide', canDecideExpense, requestController.decideExpense);
fleetRouter.get('/driver-expenses/:id/receipt', requestController.expenseReceipt);
fleetRouter.get('/leaves', requestController.listLeaves);
fleetRouter.post('/leaves/:id/decide', canDecideLeave, requestController.decideLeave);
