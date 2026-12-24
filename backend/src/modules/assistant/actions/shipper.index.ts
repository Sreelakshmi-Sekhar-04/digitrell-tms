import type { ActionDefinition } from '../assistant.types';
import { approveFixAction, rejectFixAction } from './exception-fix.action';
import { approveInvoiceAction, queryInvoiceAction, recordPaymentAction } from './invoice.action';
import { approveItemAction, rejectItemAction } from './approval.action';
import { cancelTripAction } from './cancel-trip.action';
import { createBookingAction } from './create-booking.action';
import { raiseClaimAction, withdrawClaimAction } from './claim.action';
import { editBookingAction } from './edit-booking.action';
import { extendDeadlineAction } from './extend-deadline.action';
import { acceptPodAction, hardCopyAction } from './pod.action';
import { sendAgainAction } from './send-again.action';
import { awardQuoteAction } from './award-quote.action';
import { broadcastNowAction } from './broadcast.action';

/** Shipper actions. Add one line per action; the owner of the shipper assistant edits this file only. */
export const SHIPPER_ACTIONS: ActionDefinition[] = [
  createBookingAction,
  sendAgainAction,
  broadcastNowAction,
  awardQuoteAction,
  extendDeadlineAction,
  editBookingAction,
  cancelTripAction,
  approveItemAction,
  rejectItemAction,
  approveFixAction,
  rejectFixAction,
  acceptPodAction,
  hardCopyAction,
  raiseClaimAction,
  withdrawClaimAction,
  approveInvoiceAction,
  queryInvoiceAction,
  recordPaymentAction,
];
