import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import * as tripController from './trip.controller';
import * as receiptController from '../consignee-portal/shipper-receipt.controller';

export const tripsRouter = Router();

tripsRouter.get('/', tripController.list);
tripsRouter.get('/:id', tripController.detail);

// LR (the carrier issues it; the shipper can view and print it)
const canViewLr = requirePermission('lr.view', 'Your role cannot view the LR or POD.');
tripsRouter.get('/:id/lr/print', canViewLr, tripController.lr);
tripsRouter.get('/:id/pod/photo', tripController.podPhoto);

// POD, claims and billing (shipper decisions)
tripsRouter.get('/:id/pods', canViewLr, tripController.pods);
tripsRouter.post(
  '/:id/pod/accept',
  requirePermission('pod.verify', 'Only the logistics head or an approver can approve a POD.'),
  tripController.acceptPodDoc,
);
tripsRouter.post(
  '/:id/pod/reject',
  requirePermission('pod.verify', 'Only the logistics head or an approver can reject a POD.'),
  tripController.rejectPodDoc,
);
tripsRouter.post(
  '/:id/receipt',
  requirePermission('delivery.record_receipt', 'Your role cannot record a receipt for a consignee.'),
  receiptController.record,
);
tripsRouter.post(
  '/:id/receipt/resolve',
  requirePermission(
    'delivery.resolve_discrepancy',
    'Only the logistics head or an approver can resolve a discrepancy.',
  ),
  receiptController.resolve,
);
tripsRouter.post('/:id/pod/hard-copy', tripController.hardCopy);
tripsRouter.post('/:id/claims', tripController.raiseClaimOn);
tripsRouter.post('/:id/claims/:claimId/withdraw', tripController.withdrawClaimOn);
tripsRouter.post('/:id/invoice/approve', tripController.approveInvoiceOn);
tripsRouter.post('/:id/invoice/query', tripController.queryInvoiceOn);
tripsRouter.post('/:id/invoice/pay', tripController.payInvoiceOn);
tripsRouter.post('/:id/send-again', tripController.sendAgainOn);
// Sourcing: ask every eligible carrier for a quote, and award a quote
tripsRouter.post('/:id/broadcast', tripController.broadcastOn);
tripsRouter.post('/:id/award', tripController.awardOn);

// Exceptions: cancel, edit, extend, fixes on the road
tripsRouter.post('/:id/cancel', tripController.cancel);
tripsRouter.patch('/:id', tripController.edit);
tripsRouter.post('/:id/extend', tripController.extend);
tripsRouter.post('/:id/exception/approve', tripController.approveFix);
tripsRouter.post('/:id/exception/reject', tripController.rejectFix);
