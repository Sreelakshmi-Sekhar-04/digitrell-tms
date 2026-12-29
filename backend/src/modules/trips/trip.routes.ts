import { Router } from 'express';
import * as tripController from './trip.controller';

export const tripsRouter = Router();

tripsRouter.get('/', tripController.list);
tripsRouter.get('/:id', tripController.detail);

// LR (the carrier issues it; the shipper can view and print it)
tripsRouter.get('/:id/lr', tripController.lr);
tripsRouter.get('/:id/pod/photo', tripController.podPhoto);
tripsRouter.get('/:id/invoice/print', tripController.invoicePrint);

// E-way bills the carrier made (read only for the shipper)
tripsRouter.get('/:id/eway', tripController.eway);
tripsRouter.get('/:id/eway/:ewbId/print', tripController.ewayPrint);

// Goods invoices behind the e-way bill: read, and fill in or correct after award
tripsRouter.get('/:id/goods-invoices', tripController.goodsInvoices);
tripsRouter.patch('/:id/goods-invoices/:invoiceId', tripController.patchGoodsInvoiceOn);

// Reasons (why a shipment is late or changed), both sides
tripsRouter.get('/:id/reasons', tripController.reasons);
tripsRouter.post('/:id/reasons', tripController.addReason);

// POD, claims and billing (shipper decisions)
tripsRouter.post('/:id/delivery-code/resend', tripController.resendCodeOn);
tripsRouter.post('/:id/delivery-code/confirm', tripController.confirmDeliveryOn);
tripsRouter.post('/:id/refusal/decide', tripController.decideRefusalOn);
tripsRouter.get('/:id/delivery-photos/:photoId', tripController.deliveryPhoto);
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
