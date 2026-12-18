import type { ReasonView } from '@/types/trip.types';
/** GET /insights/intelligence and GET /carrier/insights/intelligence: figures computed by the backend. */

export type IntelligencePeriod = 'month' | 'last-month' | '90d';
export type Granularity = 'week' | 'month';

export interface Compare {
  current: number | null;
  previous: number | null;
}

interface PeriodInfo {
  key: IntelligencePeriod;
  label: string;
  from: string;
  to: string;
}

export interface AttentionTrip {
  tripId: string;
  shipment: string;
  lane: string;
  carrier?: string | null;
  health: 'at-risk' | 'delayed';
  reasons: string[];
  hoursLate: number | null;
  /** The carrier's latest reason in its own words (shipper side); null = none. */
  carrierReason?: ReasonView | null;
  /** Carrier side: the shipper's name and its latest reason on the trip; null = none. */
  shipper?: string;
  shipperReason?: ReasonView | null;
}

export interface ShipperIntelligence {
  period: PeriodInfo;
  granularity: Granularity;
  kpis: {
    shipments: Compare;
    onTimePct: Compare;
    spend: Compare;
    attention: number;
    attentionParts: { delayedOrAtRisk: number; approvals: number; podsPending: number; rateCardsExpiring: number };
  };
  operational: {
    statusBreakdown: { delivered: number; inTransit: number; delayed: number; pending: number; total: number };
    active: number;
    delayed: number;
    atRisk: number;
    attentionTrips: AttentionTrip[];
    avgTransitHours: Compare;
    pickupOnTimePct: Compare;
    pickupsMeasured: number;
    deliveryOnTimePct: Compare;
    delivered: number;
    podsPending: { count: number; oldestDays: number | null };
    carrierChanges: {
      carrier: string;
      delivered: number;
      onTimePct: number | null;
      previousOnTimePct: number | null;
    }[];
    carrierAcceptance: {
      carrier: string;
      offers: number;
      accepted: number;
      declined: number;
      expired: number;
      acceptancePct: number | null;
      rejectionPct: number | null;
    }[];
    lanes: { lane: string; delivered: number; onTimePct: number | null; avgTransitHours: number | null }[];
  };
  financial: {
    spend: Compare;
    budget: number | null;
    budgetedSpend: number | null;
    costPerShipment: Compare;
    costPerTonne: Compare;
    tonnes: number | null;
    contract: { spend: number | null; shipments: number };
    spot: { spend: number | null; shipments: number };
    lanes: { lane: string; shipments: number; spend: number | null; budget: number | null }[];
    carriers: { carrier: string; shipments: number; spend: number | null }[];
    discrepancies: {
      count: number;
      total: number | null;
      rows: {
        shipment: string;
        tripId: string;
        carrier: string | null;
        agreed: number | null;
        invoiced: number | null;
        difference: number | null;
      }[];
    };
  };
  trends: {
    buckets: { label: string; shipments: number; delivered: number; onTimePct: number | null; spend: number | null }[];
    carriers: { carrier: string; onTimePct: (number | null)[] }[];
  };
}

export interface CarrierIntelligence {
  period: PeriodInfo;
  granularity: Granularity;
  kpis: { trips: Compare; completionPct: Compare; revenue: Compare; utilisationPct: Compare };
  operational: {
    running: number;
    delayed: number;
    atRisk: number;
    attentionTrips: AttentionTrip[];
    completionPct: Compare;
    onTimePct: Compare;
    delivered: number;
    fleet: {
      trucks: number;
      onTrip: number;
      available: number;
      blockedByDocuments: number;
      idleOverDays: number;
      idle: { truck: string; truckType: string; idleDays: number | null }[];
      idleCount: number;
      utilisationPct: Compare;
    };
    documents: {
      withinDays: number;
      truckAlerts: { truck: string; document: string; daysLeft: number }[];
      truckAlertCount: number;
      licencesExpiring: number;
    };
    drivers: { active: number; onTrip: number; available: number };
    podsPending: { count: number; oldestDays: number | null };
    missedOffers: number;
    settlements: { advancesWaiting: number; open: number; balance: number | null };
  };
  financial: {
    revenue: Compare;
    revenuePerTrip: Compare;
    lanes: { lane: string; trips: number; revenue: number | null }[];
    invoices: { outstandingCount: number; outstanding: number | null; overdueCount: number; overdue: number | null };
    advancesPaid: Compare;
    recordedExpenses: {
      trips: number;
      revenue: number | null;
      expenses: number | null;
      afterExpenses: number | null;
    } | null;
  };
  trends: {
    buckets: {
      label: string;
      trips: number;
      delivered: number;
      onTimePct: number | null;
      revenue: number | null;
      utilisationPct: number | null;
    }[];
  };
}

/** GET {base}/feed and {base}/history: detected insights with their lifecycle. */
export type InsightSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type InsightStatus = 'NEW' | 'RECURRING' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface InsightItem {
  id: string;
  code: string;
  entityKey: string;
  category: string;
  severity: InsightSeverity;
  positive: boolean;
  status: InsightStatus;
  recurrences: number;
  title: string;
  metric: { label: string; value: string };
  comparison: {
    label: string;
    current: number;
    previous: number;
    unit: 'count' | 'pct' | 'rupees' | 'hours';
    better: 'up' | 'down';
  } | null;
  facts: { label: string; value: string }[];
  sampleSize: string | null;
  period: string | null;
  target: string;
  whatHappened: string;
  whyItMatters: string;
  rootCause: string | null;
  recommendation: string;
  aiWritten: boolean;
  firstDetectedAt: string;
  lastDetectedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface InsightFeed {
  enabled: boolean;
  syncedAt: string | null;
  insights: InsightItem[];
}
