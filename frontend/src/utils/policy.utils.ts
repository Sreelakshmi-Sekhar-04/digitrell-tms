import type { Policy, PolicyForm } from '@/types/policy.types';
import { toRupeeInput } from '@/components/ui/Choice';

export const policyToForm = (p: Policy): PolicyForm => ({
  paymentApprovalAbove: toRupeeInput(String(p.paymentApprovalAbove)),
  quoteWindowHours: String(p.quoteWindowHours),
  podRule: p.podRule,
  freeWaitingHours: String(p.freeWaitingHours),
  hardCopyPodForPayment: p.hardCopyPodForPayment,
  paymentTermsDays: String(p.paymentTermsDays),
  freightTerms: p.freightTerms,
  riskType: p.riskType,
  insuranceNote: p.insuranceNote ?? '',
  autonomy: { ...p.autonomy },
});
