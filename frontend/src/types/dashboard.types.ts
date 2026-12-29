import type { TripSummary } from '@/types/trip.types';
import type { ReasonView } from '@/types/trip.types';

export type TripHealth = 'on-track' | 'at-risk' | 'delayed';

/** One active shipment on Home: the summary plus what the table and the detail panel need. */
export interface ActiveTripRow extends TripSummary {
  health: TripHealth | null;
  eta: string | null;
  promisedEta: string | null;
  lastLocation: string | null;
  lastUpdateAt: string | null;
  awardedAt: string | null;
  deliveredAt: string | null;
  podAcceptedAt: string | null;
  documents: { kind: string; number: string | null; fileUrl: string | null }[];
  invoice: { number: string } | null;
}

/** Counts of active shipments by the fixed health rule. */
export interface ActiveStats {
  active: number;
  onTrack: number;
  atRisk: number;
  delayed: number;
  avgDelayHours: number | null;
}

/** A decision waiting for the signed-in shipper on Home. */
export interface DashboardApproval {
  id: string;
  kind: string;
  kindLabel: string;
  tripId: string;
  ref: string;
  summary: string;
  reason: string;
  amount: number;
  createdAt: string;
}
export interface DashboardData {
  firstTime: boolean;
  setup: { id: string; title: string; done: boolean }[];
  approvals: DashboardApproval[];
  approvalsCount: number;
  /** Pending approvals per kind (PAYMENT, AWARD, CLAIM, EXCEPTION). */
  approvalsByKind?: Record<string, number>;
  /** Rate cards ending within 30 days. */
  rateCardAlerts?: { carrierId: string; carrier: string; validTo: string; daysToExpiry: number }[];
  /** Most urgent first, max 50. */
  activeTrips: ActiveTripRow[];
  activeStats: ActiveStats;
  month: {
    /** For example "December 2026" and "2026-12"; current = this month so far. */
    label?: string;
    key?: string;
    current?: boolean;
    trips: number;
    awarded: number;
    spend: number;
    budget: number | null;
    delivered: number;
    onTimePct: number | null;
    avgPodDays: number | null;
    podsPending: number;
    /** The same days of last month, for the change line. */
    previous?: { trips: number; onTimePct: number | null; spend: number };
  };
}

export type AiTarget =
  | 'rate-cards'
  | 'scorecard'
  | 'reports'
  | 'pods'
  | 'approvals'
  | 'shipments'
  | 'none'
  // carrier side
  | 'quotes'
  | 'rates'
  | 'fleet'
  | 'documents'
  | 'invoices';

/** One AI-written insight; every figure in it was computed by our code. */
export interface AiInsight {
  severity: 'act' | 'watch' | 'good';
  title: string;
  detail: string;
  action: { label: string; target: AiTarget };
  basis: string;
  facts: { label: string; value: string }[];
}

export interface AiInsightsData {
  enabled: boolean;
  generatedAt: string | null;
  periodLabel: string;
  insights: AiInsight[];
  error?: string;
}

/** A fixed AI question; the answer's figures were computed by our code. */
export interface AiQuestion {
  id: string;
  label: string;
}

export interface AiAnswer {
  answer: string;
  points: string[];
  facts: { label: string; value: string }[];
  action: { label: string; target: AiTarget };
}

export interface AiAnswerData {
  enabled: boolean;
  generatedAt: string | null;
  answer: AiAnswer | null;
  error?: string;
}

// ---- GET /insights/home (shipper Home: what needs attention today) ----

export interface HomeToday {
  /** Status IN_TRANSIT. */
  inTransit: number;
  movingAsExpected: number;
  /** Trips with a quote in, no carrier awarded and no award approval pending (the Quotes to award tile). */
  toAward: number;
  /** Of those, how many have a quote window closing today (India time). */
  toAwardClosingToday: number;
  /** Promised ETA falls today (India time), not yet delivered. */
  arrivingToday: number;
  deliveredToday: number;
  /** Past promised ETA and not delivered. Missing tracking is not a delay. */
  delayed: number;
  /** In transit, not delayed, due within 6 hours. */
  atRisk: number;
  /** Delivered, POD not yet reviewed. */
  podsPending: number;
}

export type HomeExceptionType = 'DELAYED' | 'MISSED_PICKUP' | 'NO_TRUCK_DRIVER' | 'NO_TRACKING' | 'MISSING_DOCS' | 'EWB_EXPIRING';

export interface HomeExceptionRow {
  tripId: string;
  number: string;
  origin: string | null;
  destination: string | null;
  carrier: string | null;
  types: HomeExceptionType[];
  expectedDelivery: string | null;
  delayedByHours: number | null;
  /** Whole hours since the last tracking update; null = none received yet. */
  trackingStaleHours: number | null;
  missingDocs: string[];
  /** Earliest valid-until of the active e-way bills (ISO); null = none. */
  ewbValidUntil: string | null;
  /** The carrier's latest reason or reported problem; null = none yet. */
  carrierReason: ReasonView | null;
}

export type HomePriority = 'urgent' | 'high' | 'normal';
export type HomeDecisionGroup = 'AWARD' | 'PAYMENT' | 'CLAIM' | 'EXCEPTION' | 'RATE_CARD' | 'POD' | 'QUOTES_IN' | 'NO_QUOTES' | 'ALL_PASSED';

export interface HomeDecision {
  id: string;
  group: HomeDecisionGroup;
  priority: HomePriority;
  title: string;
  detail: string | null;
  ref: string;
  tripId: string | null;
  carrier: string | null;
  amount: number | null;
  approvalId: string | null;
  waitingSince: string | null;
  dueDate: string | null;
}

export interface HomeActivity {
  id: string;
  at: string;
  who: string;
  isPerson: boolean;
  text: string;
  ref: string | null;
  tripId: string | null;
}

export interface HomeData {
  firstTime: boolean;
  setup: { id: string; title: string; done: boolean }[];
  today: HomeToday | null;
  exceptions: { total: number; items: HomeExceptionRow[] } | null;
  decisions: {
    count: number;
    approvalsCount: number;
    approvalsByKind: Record<string, number>;
    rateCardCount: number;
    podsPending: number;
    items: HomeDecision[];
  } | null;
  activity: HomeActivity[] | null;
  /** Sections that failed on the server (their value above is null). */
  errors: Partial<Record<'setup' | 'today' | 'exceptions' | 'decisions' | 'activity', string>>;
}
