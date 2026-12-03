import type { TripSummary } from '@/types/trip.types';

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
  activeTrips: TripSummary[];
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
