/**
 * The carrier's activity log is an allow-list: an action that is not written here is never shown, and each line is
 * built only from the named fields (never the whole audit data), so shipper budgets, other carriers, scores,
 * shipper-internal approvals and DigitRell staff entries cannot appear.
 */
type Data = Record<string, unknown>;

export type ActivityGroup = 'shipments' | 'money' | 'fleet' | 'settings';

export interface ActivityRule {
  text: (d: Data) => string;
  group: ActivityGroup;
  /** Also shown when the shipper side or an agent did it, on a shipment this carrier won. Otherwise own users only. */
  shared?: boolean;
  /** Invoice and payment rows: owner and accounts only (plan §2, invoices to the shipper). */
  invoice?: boolean;
}

const inr = (v: unknown) => `₹${Number(v).toLocaleString('en-IN')}`;
const say = (s: string) => () => s;

const rules = (group: ActivityGroup, texts: Record<string, (d: Data) => string>, extra: Partial<ActivityRule> = {}) =>
  Object.fromEntries(Object.entries(texts).map(([action, text]) => [action, { text, group, ...extra }]));

export const ACTIVITY_RULES: Record<string, ActivityRule> = {
  // Shipment events both sides see.
  ...rules(
    'shipments',
    {
      TRUCK_CONFIRMED: (d) => `Truck ${d.truck} confirmed, driver ${d.driver}`,
      DOCUMENTS_ISSUED: (d) => `LR ${d.lr} and e-way bill ${d.ewayBill} issued`,
      TRACK_REACHED_PICKUP: say('Driver reached pickup'),
      TRACK_LOADED: say('Loaded; on the way'),
      TRACK_LOCATION: (d) => `Location: ${d.location ?? 'shared'}`,
      TRACK_REACHED_DROP: say('Driver reached drop'),
      DELIVERED: say('Delivered'),
      DELIVERY_CODE_SENT: say('Delivery code sent to the receiver'),
      DELIVERY_CONFIRMED_BY_SHIPPER: say('Shipper confirmed receipt'),
      DELIVERY_REFUSED: (d) => `Delivery refused: ${d.reason}`,
      DELIVERY_REATTEMPT: say('Shipper decided how to finish the delivery'),
      DELIVERY_HELD: say('Shipper decided to hold the goods for now'),
      POD_RECEIVED: say('POD photo received'),
      POD_ACCEPTED: say('POD accepted'),
      POD_HARD_COPY_RECEIVED: say('Shipper received the POD hard copy'),
      DELAY_NOTICE: (d) => `Delay: ${d.description}`,
      EXCEPTION_REPORTED: (d) => `Problem reported: ${d.description}`,
      FIX_PROPOSED: (d) => `Fix proposed: ${d.label}`,
      FIX_APPROVED: (d) => `Fix approved: ${d.label}`,
      FIX_REJECTED: (d) => `Fix rejected: ${d.label}`,
      EXCEPTION_RESOLVED: say('Problem fixed; back on the road'),
      TRIP_CLOSED: say('Shipment closed'),
      TRIP_CANCELLED: say('Shipment cancelled'),
      CANCELLED: say('Shipment cancelled'),
    },
    { shared: true },
  ),
  ...rules(
    'money',
    {
      AWARDED: (d) => `Shipment awarded to you at ${inr(d.amount)}`,
      CLAIM_RAISED: (d) => `Claim ${d.claim} raised: ${inr(d.amount)}`,
      CLAIM_ACCEPTED: (d) => `Claim ${d.claim} accepted`,
      CLAIM_DISPUTED: (d) => `Claim ${d.claim} disputed`,
      CLAIM_WITHDRAWN: (d) => `Claim ${d.claim} withdrawn`,
    },
    { shared: true },
  ),
  ...rules(
    'money',
    {
      INVOICE_RECEIVED: (d) => `Invoice ${d.invoice} sent: ${inr(d.total)}`,
      INVOICE_APPROVED: (d) => `Invoice ${d.invoice} approved by the shipper`,
      INVOICE_QUERIED: (d) => `Invoice ${d.invoice} queried by the shipper`,
      INVOICE_PAID: (d) => `Invoice ${d.invoice} paid: ${inr(d.total)}`,
      PAYMENT_REMINDER: (d) => `Payment reminder sent for invoice ${d.invoice}`,
    },
    { shared: true, invoice: true },
  ),
  ...rules(
    'money',
    {
      CARRIER_INVOICE_APPROVAL_REQUESTED: say('Invoice sent to the owner for approval'),
      CARRIER_INVOICE_APPROVED: say('Owner approved the invoice'),
      CARRIER_INVOICE_REJECTED: say('Owner rejected the invoice'),
    },
    { invoice: true },
  ),
  // Own users only.
  ...rules('shipments', {
    OFFER_ACCEPTED: (d) => `Quote request accepted at ${inr(d.amount)}`,
    OFFER_DECLINED: say('Quote request passed'),
    QUOTE_SUBMITTED: (d) => `Quote sent: ${inr(d.amount)}`,
    COUNTER_OFFER: (d) => `Counter offer sent: ${inr(d.amount)}`,
    DRIVER_ACKNOWLEDGED: (d) => `${d.driver} acknowledged the trip`,
    DRIVER_DECLINED: (d) => `${d.driver} declined the trip`,
  }),
  ...rules('money', {
    DRIVER_ADVANCE_GIVEN: (d) => `Driver advance of ${inr(d.amount)} given`,
    DRIVER_ADVANCE_REQUESTED: (d) => `Driver advance of ${inr(d.amount)} sent for approval`,
    DRIVER_ADVANCE_APPROVED: (d) => `Driver advance of ${inr(d.amount)} approved`,
    DRIVER_ADVANCE_REJECTED: (d) => `Driver advance of ${inr(d.amount)} rejected`,
    DRIVER_ADVANCE_CANCELLED: (d) => `Driver advance of ${inr(d.amount)} cancelled`,
    DRIVER_ADVANCE_REVERSED: (d) => `Driver advance of ${inr(d.amount)} reversed`,
    DRIVER_EXPENSE_ADDED: (d) => `Driver expense of ${inr(d.amount)} added`,
    DRIVER_EXPENSE_APPROVED: say('Driver expense approved'),
    DRIVER_EXPENSE_REJECTED: say('Driver expense rejected'),
    DRIVER_EXPENSE_WITHDRAWN: (d) => `Driver expense of ${inr(d.amount)} withdrawn`,
    SETTLEMENT_EXPENSE_ADDED: (d) => `Trip expense of ${inr(d.amount)} added`,
    SETTLEMENT_EXPENSE_DELETED: (d) => `Trip expense of ${inr(d.amount)} removed`,
    SETTLEMENT_ALLOWANCE_OVERRIDDEN: say('Trip pay changed for this shipment'),
    SETTLEMENT_SETTLED: say('Driver account settled'),
  }),
  ...rules('fleet', {
    TRUCK_ADDED: (d) => `Truck ${d.number} added`,
    TRUCK_UPDATED: say('Truck updated'),
    TRUCK_DEACTIVATED: say('Truck deactivated'),
    TRUCK_DOC_UPLOADED: say('Truck document uploaded'),
    TRUCK_DOC_REMOVED: say('Truck document removed'),
    DRIVER_ADDED: (d) => `Driver ${d.name} added`,
    DRIVER_UPDATED: say('Driver updated'),
    DRIVER_DEACTIVATED: say('Driver deactivated'),
    DRIVER_INVITED: (d) => `${d.driver} invited to the driver app`,
    DRIVER_UPI_CHANGE_REQUESTED: say('Driver UPI change requested'),
    DRIVER_UPI_CHANGE_REQUESTED_BY_DRIVER: say('Driver asked to change their UPI ID'),
    DRIVER_UPI_CHANGE_APPROVED: say('Driver UPI change approved'),
    DRIVER_UPI_CHANGE_REJECTED: say('Driver UPI change rejected'),
    DRIVER_UPI_VERIFIED: say('Driver UPI ID verified'),
    DRIVER_ALLOWANCE_SET: say('Driver trip pay set'),
    DRIVER_LICENCE_PHOTO_UPLOADED: say('Driver licence photo uploaded'),
    DRIVER_LEAVE_ADDED: (d) => `Leave added for ${d.driver}, ${d.from} to ${d.to}`,
    DRIVER_LEAVE_APPROVED: (d) => `Leave approved for ${d.driver}, ${d.from} to ${d.to}`,
    DRIVER_LEAVE_REJECTED: (d) => `Leave rejected for ${d.driver}, ${d.from} to ${d.to}`,
    DRIVER_LEAVE_CANCELLED: (d) => `Leave cancelled for ${d.driver}, ${d.from} to ${d.to}`,
    DRIVER_LEAVE_REQUESTED: (d) => `${d.driver} asked for leave, ${d.from} to ${d.to}`,
    DRIVER_LEAVE_REQUEST_CANCELLED: (d) => `${d.driver} cancelled a leave request`,
  }),
  ...rules('settings', {
    CARRIER_POLICY_UPDATED: say('Policies changed'),
    CARRIER_PROFILE_UPDATED: say('Company profile changed'),
    LR_SERIES_SET: say('LR series set'),
    RATE_CARD_ADDED: (d) => `Rate card added: ${d.lane}`,
    RATE_CARD_UPDATED: say('Rate card updated'),
    RATE_CARD_DEACTIVATED: say('Rate card deactivated'),
    USER_INVITED: say('User invited'),
    USER_UPDATED: say('User updated'),
    USER_DEACTIVATED: say('User deactivated'),
    USER_REINVITED: say('New invite link created'),
    INVITE_ACCEPTED: say('Joined from an invite'),
  }),
};
