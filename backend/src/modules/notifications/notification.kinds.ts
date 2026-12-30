/**
 * Notification kinds added for two-way trip updates (the chat shows every Notification row, so each kind
 * is a message). One notice per event per company. Titles lead with the trip number and never carry the
 * other company's internal data (budget, other quotes, margins, advances, internal notes).
 */
export const NOTICE = {
  // carrier -> shipper
  TRUCK_ASSIGNED: 'TRUCK_ASSIGNED', // truck and driver (first name) assigned
  TRUCK_CHANGED: 'TRUCK_CHANGED', // truck or driver replaced before pickup
  LR_ISSUED: 'LR_ISSUED', // lorry receipt issued
  LR_REISSUED: 'LR_REISSUED', // old LR voided, new number issued
  REACHED_PICKUP: 'REACHED_PICKUP', // truck reached the pickup point
  IN_TRANSIT: 'IN_TRANSIT', // loaded and on the road
  REACHED_DROP: 'REACHED_DROP', // truck reached the drop point
  TRIP_DELAYED: 'TRIP_DELAYED', // delay notice with the new ETA
  TRIP_ON_HOLD: 'TRIP_ON_HOLD', // a problem put the trip on hold
  FIX_PROPOSED: 'FIX_PROPOSED', // carrier proposed a fix (shipper may need to decide)
  TRIP_RESUMED: 'TRIP_RESUMED', // problem fixed, back on the road
  DELIVERED: 'DELIVERED', // goods delivered
  POD_UPLOADED: 'POD_UPLOADED', // signed POD uploaded
  INVOICE_RECEIVED: 'INVOICE_RECEIVED', // carrier invoice sent
  CLAIM_ACCEPTED: 'CLAIM_ACCEPTED', // carrier accepted a claim
  CLAIM_DISPUTED: 'CLAIM_DISPUTED', // carrier disputed a claim
  OFFER_PASSED: 'OFFER_PASSED', // carrier passed on an offer
  // carrier -> its driver (only when the driver has a login)
  DRIVER_ASSIGNED: 'DRIVER_ASSIGNED', // you are on this shipment
  DRIVER_PASSWORD_RESET: 'DRIVER_PASSWORD_RESET', // your app password was reset by the carrier
  DRIVER_UNASSIGNED: 'DRIVER_UNASSIGNED', // you are off this shipment
  TRIP_RESCHEDULED: 'TRIP_RESCHEDULED', // pickup time changed
  ETA_UPDATED: 'ETA_UPDATED', // the carrier moved the arrival time at the drop
  // driver -> carrier company
  DRIVER_ACKNOWLEDGED: 'DRIVER_ACKNOWLEDGED', // driver has seen the assignment
  DRIVER_UPDATE: 'DRIVER_UPDATE', // driver recorded a step, problem or POD
  DRIVER_DECLINED: 'DRIVER_DECLINED', // driver cannot take the trip; the carrier reassigns
  // carrier -> its driver, about the driver's own requests and money
  DRIVER_EXPENSE_DECIDED: 'DRIVER_EXPENSE_DECIDED',
  DRIVER_LEAVE_DECIDED: 'DRIVER_LEAVE_DECIDED',
  DRIVER_UPI_DECIDED: 'DRIVER_UPI_DECIDED',
  DRIVER_SETTLED: 'DRIVER_SETTLED',
  // driver -> carrier company: requests waiting for a decision
  DRIVER_EXPENSE_ADDED: 'DRIVER_EXPENSE_ADDED',
  DRIVER_LEAVE_REQUESTED: 'DRIVER_LEAVE_REQUESTED',
  DRIVER_UPI_REQUESTED: 'DRIVER_UPI_REQUESTED',
  // shipper -> carrier
  BOOKING_EDITED: 'BOOKING_EDITED', // date, weight, cargo or receiver changed
  POD_HARD_COPY: 'POD_HARD_COPY', // original signed LR received by the shipper
  CLAIM_WITHDRAWN: 'CLAIM_WITHDRAWN', // shipper withdrew a claim the carrier had seen
} as const;
