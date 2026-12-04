export type Group = 'action' | 'transit' | 'delivered' | 'closed' | 'waiting';
export type Tone = 'neutral' | 'action' | 'progress' | 'success' | 'danger' | 'billing';

/** Per-trip facts the state needs beyond the trip row: recorded driver steps and the owner's invoice approval. */
export interface Extras {
  pickup: boolean;
  drop: boolean;
  invoiceApproval: 'PENDING' | 'REJECTED' | null;
}
export type ExtrasMap = Map<string, Extras>;

export interface CarrierState {
  /** Panel shown at the top of the load page. */
  panel:
    | 'offer'
    | 'accepted'
    | 'quoted'
    | 'closedRequest'
    | 'won'
    | 'assigned'
    | 'ready'
    | 'transit'
    | 'hold'
    | 'delivered'
    | 'unbilled'
    | 'invoiced'
    | 'closed'
    | 'cancelled';
  label: string;
  tone: Tone;
  group: Group;
  nextStep: string;
  /** 0–6 on the shared 7-stage progress bar. */
  stage: number;
}
