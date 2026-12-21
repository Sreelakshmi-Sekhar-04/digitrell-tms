import type { ShipperPolicy } from '@prisma/client';
import { Validator } from '../../validation/validator';
import { FREIGHT_TERMS, RISK_TYPES } from '../../constants/lr.constants';
import { AUTONOMY_AGENTS, DEFAULT_AUTONOMY, MAX_AUTONOMY, POD_RULES, type Autonomy } from './policy.constants';

/** Policy form; fields a client leaves out keep their value from `before`. */
export function parsePolicyUpdate(body: Record<string, unknown>, before: ShipperPolicy) {
  const v = new Validator(body);
  const paymentApprovalAbove = v.money('paymentApprovalAbove', 'the payment approval amount', { required: true });
  const quoteWindowHours = v.int('quoteWindowHours', 'the quote window in hours', 1, 48);
  const podRule = v.oneOf('podRule', 'a POD rule', POD_RULES);
  // The three rules below are optional in the request so older clients keep working.
  const freeWaitingHours = v.has('freeWaitingHours')
    ? v.int('freeWaitingHours', 'free waiting hours', 0, 72)
    : before.freeWaitingHours;
  const paymentTermsDays = v.has('paymentTermsDays')
    ? v.int('paymentTermsDays', 'payment terms in days', 0, 180)
    : before.paymentTermsDays;
  const hardCopyPodForPayment = v.has('hardCopyPodForPayment')
    ? body.hardCopyPodForPayment === true
    : before.hardCopyPodForPayment;
  // LR defaults for new bookings; optional so older clients keep working.
  const freightTerms = v.has('freightTerms')
    ? v.oneOf('freightTerms', 'the freight terms', FREIGHT_TERMS)
    : before.freightTerms;
  const riskType = v.has('riskType') ? v.oneOf('riskType', "owner's or carrier's risk", RISK_TYPES) : before.riskType;
  const insuranceNote = v.has('insuranceNote')
    ? v.text('insuranceNote', 'the insurance details', { max: 120 })
    : before.insuranceNote;
  const input = (body?.autonomy ?? {}) as Record<string, unknown>;
  const autonomy = { ...DEFAULT_AUTONOMY } as Autonomy;
  for (const agent of AUTONOMY_AGENTS) {
    const lvl = input[agent];
    if (lvl === undefined) {
      autonomy[agent] = ((before.autonomy as Partial<Autonomy>)[agent] ?? DEFAULT_AUTONOMY[agent]) as 0 | 1 | 2;
    } else if (lvl !== 0 && lvl !== 1 && lvl !== 2) {
      v.fail(`autonomy.${agent}`, 'Choose suggest only, ask first or act within limits.');
    } else if (lvl > MAX_AUTONOMY[agent]) {
      v.fail(`autonomy.${agent}`, 'In this release this agent always asks before it acts.');
    } else {
      autonomy[agent] = lvl;
    }
  }
  v.done();
  return {
    paymentApprovalAbove: paymentApprovalAbove!,
    quoteWindowHours: quoteWindowHours!,
    podRule: podRule!,
    freeWaitingHours: freeWaitingHours!,
    paymentTermsDays: paymentTermsDays!,
    hardCopyPodForPayment,
    freightTerms: freightTerms!,
    riskType: riskType!,
    insuranceNote,
    autonomy,
  };
}
