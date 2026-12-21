export type PolicyAgent = 'tender' | 'bidEvaluation' | 'billing';
export interface Policy {
  paymentApprovalAbove: number;
  quoteWindowHours: number;
  podRule: string;
  freeWaitingHours: number;
  hardCopyPodForPayment: boolean;
  paymentTermsDays: number;
  freightTerms: string;
  riskType: string;
  insuranceNote: string | null;
  autonomy: Record<PolicyAgent, number>;
  maxAutonomy: Record<PolicyAgent, number>;
}
export type PolicyForm = {
  paymentApprovalAbove: string;
  quoteWindowHours: string;
  podRule: string;
  freeWaitingHours: string;
  hardCopyPodForPayment: boolean;
  paymentTermsDays: string;
  freightTerms: string;
  riskType: string;
  insuranceNote: string;
  autonomy: Record<PolicyAgent, number>;
};
