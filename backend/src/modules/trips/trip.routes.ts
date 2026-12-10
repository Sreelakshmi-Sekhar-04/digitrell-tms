import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import * as tripController from './trip.controller';

export const tripsRouter = Router();

tripsRouter.get('/', tripController.list);
tripsRouter.get('/:id', tripController.detail);

// LR (the carrier issues it; the shipper can view and print it)
tripsRouter.get('/:id/lr', tripController.lr);
tripsRouter.get('/:id/pod/photo', tripController.podPhoto);

// POD, claims and billing (shipper decisions)
tripsRouter.post('/:id/pod/accept', tripController.acceptPodDoc);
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

// Consignee (audited change), driver report photos and consignee receipt photos
tripsRouter.put('/:id/consignee', requirePermission('shipment.assign_consignee'), tripController.consignee);
tripsRouter.get('/:id/driver-reports/:reportId/file', tripController.driverReportFile);
tripsRouter.get('/:id/receipt/photos/:photoId', tripController.receiptPhoto);
