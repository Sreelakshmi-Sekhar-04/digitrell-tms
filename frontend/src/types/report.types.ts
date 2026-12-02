export interface InsightReport {
  period: { key: string; label: string };
  kpis: {
    trips: number;
    awarded: number;
    spend: number;
    budget: number | null;
    delivered: number;
    onTimePct: number | null;
    avgPodDays: number | null;
    claims: number;
    claimValue: number;
  };
  byLane: { lane: string; trips: number; spend: number; budget: number }[];
  scorecard: {
    carrier: string;
    trips: number;
    delivered: number;
    onTimePct: number | null;
    avgPodDays: number | null;
    vsBudgetPct: number | null;
  }[];
}

export interface CarrierScorecard {
  period: { label: string };
  carriers: {
    carrierId: string;
    carrier: string;
    tripsPlaced: number;
    offersPassed: number;
    offersExpired: number;
    delivered: number;
    onTimePct: number | null;
    avgPodDays: number | null;
    claims: number;
    claimValue: number;
    avgFreightVsContractPct: number | null;
  }[];
}
