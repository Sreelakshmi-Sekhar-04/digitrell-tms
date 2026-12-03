import { Router } from 'express';
import * as approvalController from './approval.controller';

/**
 * The approvals inbox (BRD §4: recommendation, reasons, alternatives; Approve / Change / Reject).
 * Carrier awards (phase 3) and carrier invoices to pay (phase 4).
 */
export const approvalsRouter = Router();

approvalsRouter.get('/', approvalController.list);
/** Approve: award the carrier that accepted, or approve the invoice for payment. */
approvalsRouter.post('/:id/approve', approvalController.approve);
/** Reject: query the invoice back to the carrier, or refuse a claim or fix. Reason required. */
approvalsRouter.post('/:id/reject', approvalController.reject);
