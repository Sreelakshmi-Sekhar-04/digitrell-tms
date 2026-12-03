import type { PolicyAgent } from '@/types/policy.types';

export const POLICY_AGENTS: { id: PolicyAgent; name: string; desc: string }[] = [
  { id: 'tender', name: 'Tender', desc: 'Offers the load to carriers on contract, lowest rate first' },
  { id: 'bidEvaluation', name: 'Bid evaluation', desc: 'Recommends and records the award' },
  { id: 'billing', name: 'Billing', desc: 'Prepares payments of carrier invoices' },
];
export const AUTONOMY_LEVELS = ['Suggest only', 'Ask first', 'Act within limits'];
