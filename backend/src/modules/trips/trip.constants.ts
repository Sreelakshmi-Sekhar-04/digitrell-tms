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
export const REASON_SHOWN_FOR = [
  'ACCEPTANCE_REJECTED',
  'AWARD_REJECTED',
  'INVOICE_QUERIED',
  'TRIP_CANCELLED',
  'FIX_REJECTED',
  'CONSIGNEE_CHANGED',
  'CONSIGNEE_REMOVED',
];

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
  AWARD_REQUESTED: (d) => `Award to ${d.carrier} at ₹${Number(d.amount).toLocaleString('en-IN')} sent for approval`,
  AWARD_REJECTED: () => 'Award not approved; choose another quote',
  QUOTES_CLOSED: (d) => `Quote window closed with ${d.quoted} ${Number(d.quoted) === 1 ? 'quote' : 'quotes'}`,
  QUOTE_SUBMITTED: (d) => `${d.carrier} quoted ₹${Number(d.amount).toLocaleString('en-IN')}`,
  BROADCAST_SENT: (d) =>
    `Broadcast to ${d.carriers} carriers for quotes${Number(d.notJoined) ? ` (${d.notJoined} not on DigitRell yet)` : ''}`,
  OFFERS_RESTARTED: (d) =>
    `Offers sent again from the lowest rate: ${d.first} at ₹${Number(d.amount).toLocaleString('en-IN')}`,
  ACCEPTANCE_REJECTED: (d) => `${d.carrier} was not approved; offered to the next carrier`,
  AWARDED: (d) =>
    `Awarded to ${d.carrier} at ₹${Number(d.amount).toLocaleString('en-IN')}${d.contract === false ? '' : ' (contract rate)'}${d.auto ? ', lowest quote within budget' : ''}`,
  TRUCK_CONFIRMED: (d) => `Truck ${d.truck} confirmed, driver ${d.driver}`,
  DOCUMENTS_ISSUED: (d) => `LR ${d.lr} and e-way bill ${d.ewayBill} issued`,
  TRACK_REACHED_PICKUP: () => 'Driver reached pickup',
  TRACK_LOADED: () => 'Loaded; on the way',
  TRACK_LOCATION: (d) => `Location: ${d.location ?? 'shared'}`,
  EVENT_NOTE: (d) => (d.remarks ? `Note: ${d.remarks}` : d.photoFileId ? 'Photo added' : `Place: ${d.place ?? ''}`),
  TRACK_REACHED_DROP: () => 'Driver reached drop',
  DELIVERED: (d) => `Delivered: ${d.goodQty} good${Number(d.damagedQty) ? `, ${d.damagedQty} damaged` : ''}`,
  POD_RECEIVED: (d) =>
    `POD received, waiting for verification${d.qrMatched ? ' (LR number matches)' : ' (LR number did not match)'}${d.remarks ? ` — “${d.remarks}”` : ''}`,
  POD_ACCEPTED: () => 'POD accepted',
  POD_REJECTED: () => 'POD rejected',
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
  // Driver portal
  DRIVER_ACKNOWLEDGED: (d) => `Driver ${d.driver ?? ''} acknowledged the trip`.replace('  ', ' '),
  DRIVER_LOADING_STARTED: () => 'Driver: loading started',
  DRIVER_LOADING_COMPLETED: () => 'Driver: loading completed',
  DRIVER_ISSUE_REPORTED: (d) => `Driver reported: ${d.label ?? d.reason}${d.description ? ` — ${d.description}` : ''}`,
  // Receiving party
  CONSIGNEE_ASSIGNED: (d) => `Consignee set: ${d.to}`,
  CONSIGNEE_CHANGED: (d) => `Consignee changed from ${d.from} to ${d.to}`,
  CONSIGNEE_REMOVED: (d) => `Consignee ${d.from} removed`,
  DELIVERY_DETAILS_CHANGED: (d) =>
    `Delivery details changed${d.location ? `: location ${d.location}` : ''}${d.contact ? `, receiving contact ${d.contact}` : ''}`,
  CONSIGNEE_READY: (d) => `Consignee ready to receive${d.note ? ` — “${d.note}”` : ''}`,
  RECEIPT_CONFIRMED: (d) => {
    const bits = [
      Number(d.shortQty) && `${d.shortQty} short`,
      Number(d.damagedQty) && `${d.damagedQty} damaged`,
      Number(d.wrongQty) && `${d.wrongQty} wrong`,
    ].filter(Boolean);
    return `${d.onBehalf ? 'Receipt recorded by the shipper' : 'Consignee confirmed receipt'}${bits.length ? ` with ${bits.join(', ')}` : ''}`;
  },
  RECEIPT_DISCREPANCY_RESOLVED: () => 'Receipt discrepancy resolved',
  RECEIPT_REJECTED: (d) => `Consignee rejected the delivery${d.reason ? ` — “${d.reason}”` : ''}`,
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
