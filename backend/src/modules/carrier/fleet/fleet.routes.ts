import { Router } from 'express';
import { requireCarrierRole, requirePermission } from '../../../middleware/auth.middleware';
import { uploadSingle } from '../../../middleware/upload.middleware';
import * as driverController from './driver.controller';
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

// Driver app login (owner or dispatcher): give or revoke; revoking ends the driver's sessions at once.
const canManageDriverLogin = requirePermission('driver.manage');
fleetRouter.post('/drivers/:id/login', canManageDriverLogin, driverController.enableLogin);
fleetRouter.post('/drivers/:id/login/revoke', canManageDriverLogin, driverController.revokeLogin);
