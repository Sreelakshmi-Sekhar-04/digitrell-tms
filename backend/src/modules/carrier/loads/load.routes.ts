import { Router } from 'express';
import { requireCarrierRole } from '../../../middleware/auth.middleware';
import { uploadMany, uploadSingle } from '../../../middleware/upload.middleware';
import { DELIVERY_PHOTO_MAX } from '../../../constants/delivery.constants';
import { POD_MAX_FILE } from '../../documents/pod-photo.service';
import * as advanceController from './advance.controller';
import * as settlementController from './settlement.controller';
import * as billingController from './billing.controller';
import * as executionController from './execution.controller';
import * as loadController from './load.controller';

/**
 * Loads (carrier spec C1, C2): contract-rate offers and won trips. The carrier is offered a load at the
 * shipper's contract rate and can only accept or pass; the amount is fixed when the offer is created.
 * Accept and decline go through the shared tender service so both sides stay consistent.
 */
export const loadsRouter = Router();

const canQuote = requireCarrierRole(
  ['OWNER', 'TRAFFIC_MANAGER'],
  'Only the owner or traffic manager can answer quote requests.',
);
const canExecute = requireCarrierRole(
  ['OWNER', 'TRAFFIC_MANAGER'],
  'Only the owner or traffic manager can assign trucks.',
);
const canRun = requireCarrierRole(
  ['OWNER', 'TRAFFIC_MANAGER'],
  'Only the owner or traffic manager can record trip steps, problems, the POD and claims.',
);
const canBill = requireCarrierRole(
  ['OWNER', 'ACCOUNTS'],
  'Only the owner or accounts can send invoices and payment reminders.',
);
const canAdvance = requireCarrierRole(
  ['OWNER', 'TRAFFIC_MANAGER', 'ACCOUNTS'],
  'Only the owner, traffic manager or accounts can give driver advances.',
);
const canReverse = requireCarrierRole(['OWNER', 'ACCOUNTS'], 'Only the owner or accounts can reverse an advance.');
const podUpload = uploadSingle('photo', POD_MAX_FILE, 'That photo is over 5 MB. Upload a smaller photo or PDF.');
const photosUpload = uploadMany(
  'photos',
  DELIVERY_PHOTO_MAX,
  POD_MAX_FILE,
  'A photo is over 5 MB. Attach smaller photos.',
);

// Offers
loadsRouter.get('/loads', loadController.list);
loadsRouter.get('/loads/:id', loadController.detail);
loadsRouter.post('/loads/:id/accept', canQuote, loadController.accept);
loadsRouter.post('/loads/:id/quote', canQuote, loadController.quote);
loadsRouter.post('/loads/:id/counter', canQuote, loadController.counter);
loadsRouter.post('/loads/:id/decline', canQuote, loadController.decline);
loadsRouter.post('/loads/:id/pass', canQuote, loadController.decline);

// Truck and driver (phase 4) and the LR (carrier-issued)
loadsRouter.get('/loads/:id/assignment-options', canExecute, executionController.assignmentChoices);
loadsRouter.post('/loads/:id/assign', canExecute, executionController.assign);
loadsRouter.post('/loads/:id/lr', canExecute, executionController.issue);
loadsRouter.post('/loads/:id/lr/reissue', canExecute, executionController.reissue);
loadsRouter.get('/loads/:id/lr', executionController.printLr);

// Phase 5: on the road
loadsRouter.post('/loads/:id/events', canRun, executionController.event);
loadsRouter.post('/loads/:id/delivered', canRun, photosUpload, executionController.delivered);
loadsRouter.post('/loads/:id/delivery-code', canRun, executionController.resendCode);
loadsRouter.post('/loads/:id/refused', canRun, photosUpload, executionController.refused);
loadsRouter.get('/loads/:id/delivery-photos/:photoId', executionController.deliveryPhoto);
loadsRouter.post('/loads/:id/exceptions', canRun, executionController.reportException);
loadsRouter.post('/exceptions/:id/proposal', canRun, executionController.proposeFix);
loadsRouter.post('/exceptions/:id/resolve', canRun, executionController.resolveException);
loadsRouter.post('/loads/:id/pod', canRun, podUpload, executionController.pod);
loadsRouter.get('/loads/:id/pod/photo', executionController.podPhoto);
loadsRouter.get('/loads/:id/invoice/print', canBill, executionController.invoicePrint);
loadsRouter.get('/loads/:id/reasons', executionController.reasons);
loadsRouter.post('/loads/:id/reasons', canRun, executionController.addReason);
loadsRouter.post('/claims/:id/respond', canRun, executionController.claimResponse);

// Phase 6: billing, and approvals (owner: invoices above the limit)
loadsRouter.post('/loads/:id/invoice', canBill, billingController.invoice);
loadsRouter.post('/loads/:id/invoice/remind', canBill, billingController.remind);
loadsRouter.get('/approvals', billingController.approvals);
loadsRouter.post('/approvals/:id/approve', billingController.approve);
loadsRouter.post('/approvals/:id/reject', billingController.reject);

// Driver advances (carrier only): trip money, give, cancel while pending, reverse once paid.
// Approve and reject go through /approvals/:id/* above (routed by kind).
loadsRouter.get('/loads/:id/money', advanceController.tripMoney);
loadsRouter.post('/loads/:id/advances', canAdvance, advanceController.give);
loadsRouter.post('/advances/:id/cancel', canAdvance, advanceController.cancel);
loadsRouter.post('/advances/:id/reverse', canReverse, advanceController.reverse);

// Home (spec C2)
loadsRouter.get('/home', loadController.home);

// The driver's account for a trip: expenses, trip pay, settle (roles checked in the service).
loadsRouter.get('/loads/:id/settlement', settlementController.get);
loadsRouter.post('/loads/:id/expenses', canAdvance, settlementController.addExpense);
loadsRouter.delete('/driver-expenses/:id', canAdvance, settlementController.removeExpense);
loadsRouter.post('/loads/:id/settlement/allowance', canReverse, settlementController.overrideAllowance);
loadsRouter.post('/loads/:id/settle', canReverse, settlementController.settle);
