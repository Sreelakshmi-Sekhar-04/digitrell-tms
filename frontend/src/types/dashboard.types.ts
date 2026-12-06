import type { TripSummary } from '@/types/trip.types';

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
  /** Rate cards ending within 30 days. */
  rateCardAlerts?: { carrierId: string; carrier: string; validTo: string; daysToExpiry: number }[];
  /** Most urgent first, max 50. */
  activeTrips: ActiveTripRow[];
  activeStats: ActiveStats;
  month: {
    trips: number;
    awarded: number;
    spend: number;
    budget: number | null;
    delivered: number;
    onTimePct: number | null;
    avgPodDays: number | null;
    podsPending: number;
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
