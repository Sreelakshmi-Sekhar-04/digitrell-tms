import { Router } from 'express';
import { requireCarrierRole, requirePermission } from '../../../middleware/auth.middleware';
import { uploadMany, uploadSingle } from '../../../middleware/upload.middleware';
import { TRIP_FILE_MAX } from '../../documents/trip-file.service';
import { POD_PAGE_MAX_FILE, POD_PAGE_MAX_FILES } from '../../documents/pod-page.service';
import * as lrController from '../../documents/lr.controller';
import * as advanceController from './advance.controller';
import * as expenseController from './expense.controller';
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
const podUpload = uploadMany(
  'files',
  POD_PAGE_MAX_FILE,
  POD_PAGE_MAX_FILES,
  'A page is over 5 MB. Upload a smaller photo or PDF.',
  'photo',
);

const canViewLr = requirePermission('lr.view', 'Your role cannot view the LR.');
const canManageLr = requirePermission('lr.manage', 'Only the owner or traffic manager can prepare the LR.');
const eventPhoto = uploadSingle('photo', TRIP_FILE_MAX, 'That photo is over 5 MB. Upload a smaller photo.');

// Offers
loadsRouter.get('/loads', loadController.list);
loadsRouter.get('/loads/:id', loadController.detail);
loadsRouter.post('/loads/:id/accept', canQuote, loadController.accept);
loadsRouter.post('/loads/:id/quote', canQuote, loadController.quote);
loadsRouter.post('/loads/:id/decline', canQuote, loadController.decline);
loadsRouter.post('/loads/:id/pass', canQuote, loadController.decline);

// Truck and driver (phase 4) and the LR (carrier-issued)
loadsRouter.post('/loads/:id/assign', canExecute, executionController.assign);
loadsRouter.post('/loads/:id/lr', canManageLr, executionController.issue);
loadsRouter.post('/loads/:id/lr/reissue', canManageLr, executionController.reissue);
loadsRouter.get('/loads/:id/lr', canViewLr, executionController.printLr);
// Structured LR: working copy, preview and PDF (lr.view to read, lr.manage to change).
loadsRouter.get('/loads/:id/lr/draft', canViewLr, lrController.carrierDraft);
loadsRouter.put('/loads/:id/lr/draft', canManageLr, lrController.carrierSaveDraft);
loadsRouter.get('/loads/:id/lr/preview', canViewLr, lrController.carrierPreview);
loadsRouter.get('/loads/:id/lr/pdf', canViewLr, lrController.carrierPdf);
loadsRouter.get('/loads/:id/lr/history', canViewLr, lrController.carrierOverview);

// Phase 5: on the road
loadsRouter.post('/loads/:id/events', canRun, eventPhoto, executionController.event);
loadsRouter.post('/loads/:id/delivered', canRun, eventPhoto, executionController.delivered);
loadsRouter.post('/loads/:id/exceptions', canRun, executionController.reportException);
loadsRouter.post('/exceptions/:id/proposal', canRun, executionController.proposeFix);
loadsRouter.post('/exceptions/:id/resolve', canRun, executionController.resolveException);
loadsRouter.post('/loads/:id/pod', canRun, podUpload, executionController.pod);
loadsRouter.get('/loads/:id/pod/photo', canViewLr, executionController.podPhoto);
loadsRouter.get('/loads/:id/pod', canViewLr, executionController.podStatus);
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

// Driver trip expenses: desk adds (expense.submit), owner / accounts review (expense.review). Never part of freight.
const canSubmitExpense = requirePermission('expense.submit', 'Only the owner or traffic manager can add driver expenses.');
const canReviewExpense = requirePermission('expense.review', 'Only the owner or accounts can approve or reject expenses.');
const receiptUpload = uploadSingle('receipt', TRIP_FILE_MAX, 'That receipt is over 5 MB. Upload a smaller photo or PDF.');
loadsRouter.get('/loads/:id/expenses', expenseController.list);
loadsRouter.post('/loads/:id/expenses', canSubmitExpense, receiptUpload, expenseController.add);
loadsRouter.get('/loads/:id/expenses/:expenseId/receipt', expenseController.receipt);
loadsRouter.post('/loads/:id/expenses/:expenseId/approve', canReviewExpense, expenseController.approve);
loadsRouter.post('/loads/:id/expenses/:expenseId/reject', canReviewExpense, expenseController.reject);
loadsRouter.delete('/loads/:id/expenses/:expenseId', canSubmitExpense, expenseController.remove);

// Home (spec C2)
loadsRouter.get('/home', loadController.home);
