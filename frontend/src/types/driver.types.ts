import type { DeliveryCodeStatus } from '@/types/carrier.types';

/** Shapes of /api/driver (see docs/carrier/driver-app.md). The API sends no money, shipper or other-driver data. */

export type DriverGroup = 'current' | 'upcoming' | 'recent';

export interface DriverTripRow {
  id: string;
  number: string;
  status: string;
  label: string;
  group: DriverGroup;
  pickupCity: string | null;
  dropCity: string | null;
  pickupDate: string | null;
  reportingAt: string | null;
  truckNumber: string | null;
}

export interface DriverPlace {
  name: string | null;
  city: string | null;
  address: string | null;
  contactName: string | null;
  contactPhone: string | null;
  hours: string | null;
}

export interface DriverAllowed {
  reachedPickup: boolean;
  loaded: boolean;
  reachedDrop: boolean;
  delivered: boolean;
  problem: boolean;
  pod: boolean;
}

export interface DriverTrip {
  id: string;
  number: string;
  status: string;
  label: string;
  pickup: DriverPlace;
  drop: DriverPlace;
  pickupDate: string | null;
  reportingAt: string | null;
  pickupEta: string | null;
  /** The delivery time the shipper gave at booking (read only). */
  expectedDeliveryAt: string | null;
  /** Latest arrival the carrier or driver reported. */
  eta: string | null;
  material: string | null;
  materials: { name: string; quantity: number | null; unit: string | null }[];
  weightKg: number | null;
  oversized: boolean;
  receiverContact: string | null;
  truckNumber: string | null;
  lrNumber: string | null;
  ewayBillNumber: string | null;
  /** The POD photo was uploaded (by the driver or the carrier). */
  podUploaded?: boolean;
  steps: { reachedPickup: boolean; reachedDrop: boolean };
  /** The consignee's delivery code while the truck is at the drop: status only, never the code. */
  deliveryCode: DeliveryCodeStatus | null;
  allowed: DriverAllowed;
  acknowledgedAt: string | null;
}

export type ProblemKind = 'DELAY' | 'BREAKDOWN' | 'ACCIDENT' | 'OTHER';
export type DriverEventType = 'REACHED_PICKUP' | 'LOADED' | 'REACHED_DROP';

/** One step the driver can take on a trip, in the order the road goes. */
export type DriverStep = 'reachedPickup' | 'loaded' | 'reachedDrop' | 'delivered' | 'problem' | 'pod';

// ---------- Money, expenses, profile and leave (docs/carrier/driver-app.md) ----------

export type ExpenseType = 'DIESEL' | 'TOLL' | 'FOOD' | 'LOADING' | 'REPAIR' | 'OTHER';
export type ExpenseStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

export interface DriverExpense {
  id: string;
  tripId: string;
  tripNumber: string | null;
  type: ExpenseType;
  amount: number;
  note: string | null;
  status: ExpenseStatus;
  addedBy: 'DRIVER' | 'CARRIER';
  hasReceipt: boolean;
  rejectReason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface DriverAdvanceRow {
  id: string;
  kind: 'ADVANCE' | 'REVERSAL';
  amount: number;
  purpose: string;
  mode: string;
  paidAt: string;
}

export interface TripAccount {
  trip: { id: string; number: string };
  summary: { allowance: number; allowanceFixed: boolean; advances: number; approvedExpenses: number; balance: number; settled: boolean };
  advances: DriverAdvanceRow[];
  expenses: DriverExpense[];
}

export interface EarningsTrip {
  tripId: string;
  number: string;
  pickupCity: string | null;
  dropCity: string | null;
  pickupDate: string | null;
  deliveredAt: string | null;
  allowance: number;
  advances: number;
  approvedExpenses: number;
  balance: number;
  paid: boolean;
}

export interface Earnings {
  month: string;
  totals: { earned: number; paid: number; pending: number; trips: number };
  awaitingApproval: { count: number; amount: number };
  trips: EarningsTrip[];
}

export interface DriverSettlementRow {
  id: string;
  tripId: string;
  number: string;
  route: string;
  deliveredAt: string | null;
  status: 'DRAFT' | 'SETTLED';
  allowance: number;
  advances: number;
  approvedExpenses: number;
  balance: number;
  direction: 'DRIVER_RETURNS' | 'CARRIER_PAYS' | 'CARRY_FORWARD' | 'NIL';
  settledAt: string | null;
  paidBy: string | null;
}

export interface DriverHistory {
  from: string;
  to: string;
  totals: { trips: number; allowance: number };
  trips: Pick<EarningsTrip, 'tripId' | 'number' | 'pickupCity' | 'dropCity' | 'pickupDate' | 'deliveredAt' | 'allowance' | 'paid'>[];
}

export interface DriverProfile {
  name: string;
  phone: string;
  carrierName: string | null;
  language: string;
  licence: {
    number: string | null;
    class: string | null;
    expiry: string | null;
    state: 'OK' | 'EXPIRING' | 'EXPIRED' | 'MISSING';
    daysLeft: number | null;
    hasPhoto: boolean;
    photoUploadedAt: string | null;
  };
  upi: { id: string | null; verified: boolean; pendingId: string | null };
  tripAllowance: number | null;
}

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export interface DriverLeaveRow {
  id: string;
  from: string;
  to: string;
  reason: string | null;
  status: LeaveStatus;
  requestedBy: 'DRIVER' | 'CARRIER';
  rejectReason: string | null;
  createdAt: string;
}

/** GET /driver/calendar?month=: the days the driver's trips hold them (to = last day held; a late on-road trip ends today) and their leave. */
export interface DriverCalendarTrip {
  id: string;
  number: string;
  route: string;
  from: string;
  to: string;
  delivered: boolean;
  /** On the road and past its due day. */
  late: boolean;
}
export interface DriverCalendar {
  month: string;
  trips: DriverCalendarTrip[];
  leaves: DriverLeaveRow[];
}
