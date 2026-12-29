/** Trips per page on the Trips list. */
export const PAGE_SIZE = 20;

/** Tabs on the Trips list (design: All / Needs action / In transit / Delivered and billed / Closed). */
export const GROUPS = {
  action: ['ON_HOLD', 'DELIVERED'],
  transit: ['AWARDED', 'SOURCING_TRUCK', 'TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT'],
  delivered: ['POD_RECEIVED', 'INVOICED'],
  closed: ['CLOSED', 'CANCELLED'],
} as const;

/** How each offer is shown to the shipper. */
export const OFFER_LABEL: Record<string, string> = {
  QUEUED: 'Waiting in line',
  REQUESTED: 'Offered',
  ACCEPTED: 'Accepted',
  AWARDED: 'Accepted',
  DECLINED: 'Passed',
  EXPIRED: 'No answer',
  REJECTED_BY_SHIPPER: 'Not approved (old)',
  WITHDRAWN: 'Withdrawn',
  QUOTED: 'Quoted',
  LOST: 'Not chosen',
};

/** The audit actions whose reason is shown after the activity text. */
export const REASON_SHOWN_FOR = ['ACCEPTANCE_REJECTED', 'AWARD_REJECTED', 'INVOICE_QUERIED', 'TRIP_CANCELLED', 'FIX_REJECTED'];

/** Plain-words activity line for each audit action. */
export const ACTION_TEXT: Record<string, (d: Record<string, unknown>) => string> = {
  BOOKED: (d) => `Booked on the ${d.channel ?? 'web'}`,
  QUOTES_REQUESTED: (d) =>
    `${d.mode === 'CONTRACT' ? 'Contract rate offered to' : 'Quote request sent to'} ${(d.carriers as string[])?.length ?? 0} carriers`,
  OFFER_SENT: (d) =>
    `Offered to ${d.carrier} at ₹${Number(d.amount).toLocaleString('en-IN')} (contract rate, ${d.sequence} of ${d.of})`,
  OFFER_ACCEPTED: (d) => `${d.carrier} accepted at ₹${Number(d.amount).toLocaleString('en-IN')}`,
  OFFER_DECLINED: (d) => `${d.carrier} passed${d.reason ? ` — “${d.reason}”` : ''}`,
  OFFER_EXPIRED: (d) => `${d.carrier} did not answer in time`,
  OFFERS_EXHAUSTED: () => 'No carrier accepted',
  AWARD_REQUESTED: (d) =>
    `Award to ${d.carrier} at ₹${Number(d.amount).toLocaleString('en-IN')} sent for approval`,
  AWARD_REJECTED: () => 'Award not approved; choose another quote',
  QUOTES_CLOSED: (d) => `Quote window closed with ${d.quoted} ${Number(d.quoted) === 1 ? 'quote' : 'quotes'}`,
  QUOTE_SUBMITTED: (d) => `${d.carrier} quoted ₹${Number(d.amount).toLocaleString('en-IN')}`,
  COUNTER_OFFER: (d) =>
    `${d.carrier} sent a counter offer of ₹${Number(d.amount).toLocaleString('en-IN')}`,
  BROADCAST_SENT: (d) =>
    `Broadcast to ${d.carriers} carriers for quotes${Number(d.notJoined) ? ` (${d.notJoined} not on DigitRell yet)` : ''}`,
  OFFERS_RESTARTED: (d) =>
    `Offers sent again from the lowest rate: ${d.first} at ₹${Number(d.amount).toLocaleString('en-IN')}`,
  ACCEPTANCE_REJECTED: (d) => `${d.carrier} was not approved; offered to the next carrier`,
  AWARDED: (d) =>
    `Awarded to ${d.carrier} at ₹${Number(d.amount).toLocaleString('en-IN')}${d.contract === false ? '' : ' (contract rate)'}${d.auto ? ', lowest quote within budget' : ''}`,
  TRUCK_CONFIRMED: (d) => `Truck ${d.truck} confirmed, driver ${d.driver}`,
  DOCUMENTS_ISSUED: (d) => `LR ${d.lr} and e-way bill ${d.ewayBill} issued`,
  EWB_GENERATED: (d) => `E-way bill ${d.number} generated for invoice ${d.invoice}`,
  EWB_RECOVERED: (d) => `E-way bill ${d.number} found and attached after a timeout`,
  EWB_FETCHED: (d) => `E-way bill ${d.number} fetched for invoice ${d.invoice}`,
  EWB_MANUAL_ENTERED: (d) => `E-way bill ${d.number} entered by hand`,
  EWB_VEHICLE_UPDATED: (d) => `E-way bill ${d.number}: vehicle changed to ${d.to}`,
  EWB_CANCELLED: (d) => `E-way bill ${d.number} cancelled`,
  EWB_VOIDED: (d) => `E-way bill ${d.number} marked void`,
  EWB_EXTENDED: (d) => `E-way bill ${d.number} extended`,
  EWB_EXPIRED: (d) => `E-way bill ${d.number} expired`,
  EWB_DATA_REQUESTED: () => 'Carrier asked for invoice details needed for the e-way bill',
  GOODS_INVOICE_UPDATED: () => 'Invoice and tax details updated for the e-way bill',
  EWB_CANCEL_DUE: () => 'Shipment cancelled: the carrier must cancel its e-way bill within 24 hours',
  TRACK_REACHED_PICKUP: () => 'Driver reached pickup',
  DELIVERY_TIME_SUGGESTED: () => 'Expected delivery time suggested by the system',
  TRACK_LOADED: () => 'Loaded; on the way',
  TRACK_LOCATION: (d) => `Location: ${d.location ?? 'shared'}`,
  TRACK_REACHED_DROP: () => 'Driver reached drop',
  DELIVERED: (d) => `Delivered: ${d.goodQty} good${Number(d.damagedQty) ? `, ${d.damagedQty} damaged` : ''}${Number(d.shortQty) ? `, ${d.shortQty} missing` : ''}${d.consigneeRemarks ? ` — consignee: “${d.consigneeRemarks}”` : ''}`,
  DELIVERY_CODE_SENT: (d) => `Delivery code sent to the receiver (${d.to})`,
  DELIVERY_CODE_NOT_SENT: () => 'Delivery code could not be sent by SMS',
  DELIVERY_CONFIRMED_BY_SHIPPER: (d) => `Shipper confirmed receipt without the code: “${d.note}”`,
  DELIVERY_REFUSED: (d) => `Delivery refused: ${d.reason}`,
  DELIVERY_REATTEMPT: (d) =>
    d.decision === 'RETURN' ? 'Shipper decided: return the goods to the consignor' : 'Shipper decided: deliver again',
  DELIVERY_HELD: () => 'Shipper decided: hold the goods for now',

  POD_RECEIVED: (d) =>
    `POD photo received${d.qrMatched ? ', QR matches LR' : ', QR did not match'}${d.remarks ? ` — “${d.remarks}”` : ''}`,
  POD_ACCEPTED: () => 'POD accepted',
  POD_HARD_COPY_RECEIVED: () => 'POD hard copy received',
  CLAIM_RAISED: (d) => `Claim ${d.claim} raised: ₹${Number(d.amount).toLocaleString('en-IN')}`,
  CLAIM_ACCEPTED: (d) => `Carrier accepted claim ${d.claim}`,
  CLAIM_DISPUTED: (d) => `Carrier disputed claim ${d.claim}${d.note ? `: “${d.note}”` : ''}`,
  CLAIM_HEAD_APPROVAL: (d) =>
    `Claim ${d.claim} (₹${Number(d.amount).toLocaleString('en-IN')}) is waiting for the Head – Logistics`,
  CLAIM_HEAD_APPROVED: (d) => `Head – Logistics approved claim ${d.claim}; sent to the carrier`,
  CLAIM_HEAD_REJECTED: (d) => `Head – Logistics did not approve claim ${d.claim}${d.reason ? `: “${d.reason}”` : ''}`,
  CLAIM_WITHDRAWN: (d) => `Claim ${d.claim} withdrawn`,
  INVOICE_RECEIVED: (d) => `Invoice ${d.invoice} received: ₹${Number(d.total).toLocaleString('en-IN')}`,
  INVOICE_APPROVED: (d) => `Invoice ${d.invoice} approved${d.by ? ` (${d.by})` : ''}`,
  PAYMENT_REMINDER: (d) => `Payment reminder for invoice ${d.invoice} (due ${String(d.dueDate).slice(0, 10)})`,
  INVOICE_QUERIED: (d) => `Invoice ${d.invoice} queried`,
  INVOICE_PAID: (d) =>
    `Paid ₹${Number(d.total).toLocaleString('en-IN')} by ${d.mode === 'UPI' ? 'UPI' : 'bank transfer'}, ref ${d.reference}`,
  TRIP_CLOSED: () => 'Shipment closed',
  TRIP_CANCELLED: () => 'Shipment cancelled',
  BOOKING_EDITED: (d) => `Shipment edited${d.requoted ? '; offers restarted from the lowest rate' : ''}`,
  DEADLINE_EXTENDED: (d) => `Response time extended by ${d.hours} h`,
  DELAY_NOTICE: (d) => `Delay: ${d.description}`,
  EXCEPTION_REPORTED: (d) => `Problem reported: ${String(d.kind).toLowerCase()} — ${d.description}`,
  FIX_PROPOSED: (d) =>
    `Fix proposed: ${d.label}${Number(d.extraCost) ? ` (₹${Number(d.extraCost).toLocaleString('en-IN')}, paid by ${d.payer === 'SHIPPER' ? 'you' : 'carrier'})` : ''}`,
  FIX_APPROVED: (d) => `Fix approved: ${d.label}`,
  FIX_REJECTED: (d) => `Fix rejected: ${d.label}`,
  EXCEPTION_RESOLVED: (d) => `Back on the road${d.truck ? ` with truck ${d.truck}` : ''}`,
};
export const AGENTS: Record<string, string> = {
  'tender-agent': 'Tender agent',
  'bid-evaluation-agent': 'Bid evaluation agent',
  'documents-agent': 'Documents agent',
  'tracking-agent': 'Tracking agent',
  'pod-agent': 'POD agent',
  'billing-agent': 'Billing agent',
  'exception-agent': 'Exception agent',
  coordinator: 'Coordinator',
  carrier: 'Carrier',
};

/** Cargo lines on a booking: how many, how long a name, how many packages, and the largest single dimension. */
export const MAX_MATERIALS = 10;
export const MAX_MATERIAL_NAME = 80;
export const MIN_PACKAGE_QTY = 1;
export const MAX_PACKAGE_QTY = 100000;
export const MAX_DIMENSION: Record<string, number> = { cm: 2000, m: 20, ft: 65 };
