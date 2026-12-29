export interface CarrierReport {
  period: { key: string; label: string };
  /** Accounts role: money figures only, no on-time or POD columns. */
  moneyOnly: boolean;
  kpis: {
    billed: { amount: number; trips: number };
    margin: { pct: number | null; trips: number; unknown: number; floorPct: number };
    unbilled: { amount: number; trips: number; late: number; lateAfterDays: number };
    overdue: { amount: number; invoices: number; shippers: number };
  };
  lanes: { lane: string; trips: number; marginPct: number | null; unknown: number }[];
  shippers: {
    shipper: string;
    shipments: number;
    onTimePct?: number | null;
    avgPodDays?: number | null;
    paysInDays: number | null;
  }[];
}
