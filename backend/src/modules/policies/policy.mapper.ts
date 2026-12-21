import type { ShipperPolicy } from '@prisma/client';
import { toNumber } from '../../utils/number.utils';
import { AUTONOMY_AGENTS, DEFAULT_AUTONOMY, MAX_AUTONOMY, type Autonomy } from './policy.constants';

export const toPolicyView = (p: ShipperPolicy) => ({
  paymentApprovalAbove: toNumber(p.paymentApprovalAbove),
  quoteWindowHours: p.quoteWindowHours,
  podRule: p.podRule,
  freeWaitingHours: p.freeWaitingHours,
  hardCopyPodForPayment: p.hardCopyPodForPayment,
  paymentTermsDays: p.paymentTermsDays,
  freightTerms: p.freightTerms,
  riskType: p.riskType,
  insuranceNote: p.insuranceNote,
  // Only the current agents: older rows may still hold keys of removed agents.
  autonomy: Object.fromEntries(
    AUTONOMY_AGENTS.map((a) => [a, (p.autonomy as Partial<Autonomy>)[a] ?? DEFAULT_AUTONOMY[a]]),
  ) as Autonomy,
  maxAutonomy: MAX_AUTONOMY,
  updatedAt: p.updatedAt,
});
