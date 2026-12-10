import type { InsightItem } from '@/types/intelligence.types';

/** One short line per detector code: what this costs if nothing is done. The detectors only carry the longer why-it-matters text. */
export const IMPACT: Record<string, string> = {
  // Shipper
  DELAYED_SHIPMENTS: 'Potential delivery delays',
  AT_RISK_SHIPMENTS: 'Deliveries may slip past the promised time',
  PICKUP_LATE: 'Late pickups push every later step back',
  ON_TIME_DROP: 'More customers receive goods late',
  ON_TIME_UP: 'Fewer late deliveries to chase',
  CARRIER_ON_TIME_DROP: 'Risk of repeat delays on this carrier',
  CARRIER_LOW_ACCEPTANCE: 'Slower truck sourcing and fewer quotes',
  LANE_ON_TIME_LOW: 'Repeat delays on this lane',
  OVER_BUDGET: 'Freight cost above plan',
  RATE_DISCREPANCY: 'Possible overpayment on invoices',
  HIGH_SPOT_SHARE: 'Higher freight cost and less price certainty',
  APPROVALS_WAITING: 'Awards and payments are held up',
  CLAIMS_OPEN: 'Unresolved claims delay recovery',
  EXCEPTIONS_OPEN: 'Shipments stay on hold',
  PODS_PENDING: 'Invoices cannot be cleared for payment',
  RATE_CARDS_EXPIRING: 'Contract rates lapse and spot rates apply',
  // Carrier
  DELAYED_TRIPS: 'Shipper confidence and on-time score fall',
  AT_RISK_TRIPS: 'Trips may miss the promised time',
  TRUCKS_BLOCKED: 'Trucks cannot take loads',
  DOCS_EXPIRING: 'Trucks may be blocked from trips',
  LICENCES_EXPIRING: 'Drivers may not be allowed to drive',
  IDLE_TRUCKS: 'Idle trucks earn nothing',
  UTILISATION_DROP: 'Lower revenue from the same fleet',
  UTILISATION_UP: 'More revenue from the same fleet',
  OVERDUE_INVOICES: 'Cash is tied up',
  SETTLEMENTS_OPEN: 'Driver money is still open',
  ADVANCES_WAITING: 'Drivers wait for their advance',
  MISSED_OFFERS: 'Loads went to other carriers',
  COMPLETION_LOW: 'Cancelled trips hurt future awards',
};

export const impactOf = (i: InsightItem) => IMPACT[i.code] ?? (i.positive ? 'No action needed' : i.whyItMatters);
