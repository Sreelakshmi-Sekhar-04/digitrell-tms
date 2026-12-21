import type { ActionDefinition } from '../assistant.types';
import { assignTruckAction } from './carrier/assign-truck.action';
import { respondClaimAction } from './carrier/claim.action';
import {
  approveInvoiceAction,
  rejectInvoiceAction,
  sendInvoiceAction,
  sendInvoiceReminderAction,
} from './carrier/billing.action';
import { proposeFixAction, reportProblemAction, resolveProblemAction } from './carrier/exception.action';
import { acceptOfferAction, declineOfferAction } from './carrier/offer.action';
import { issueLrAction } from './carrier/issue-lr.action';
import { uploadPodAction } from './carrier/pod.action';
import { addTripEventAction, markDeliveredAction } from './carrier/tracking.action';

/** Carrier actions (files in actions/carrier/*.action.ts). One line per action; the carrier owner edits this file only. */
export const CARRIER_ACTIONS: ActionDefinition[] = [
  acceptOfferAction,
  declineOfferAction,
  assignTruckAction,
  issueLrAction,
  addTripEventAction,
  markDeliveredAction,
  reportProblemAction,
  proposeFixAction,
  resolveProblemAction,
  uploadPodAction,
  respondClaimAction,
  sendInvoiceAction,
  sendInvoiceReminderAction,
  approveInvoiceAction,
  rejectInvoiceAction,
];
