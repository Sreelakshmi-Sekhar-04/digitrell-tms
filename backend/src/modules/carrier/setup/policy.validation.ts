import { Prisma } from '@prisma/client';
import { DEFAULT_CARRIER_AUTONOMY } from '../../../constants/carrier.constants';
import { Validator } from '../../../validation/validator';
import { AGENTS, type Agent } from './setup.constants';

/** `currentAutonomy` is what is stored now; `isActiveUser` checks the backup approver (the only database check). */
export async function parsePolicy(
  body: Record<string, unknown>,
  userId: string,
  currentAutonomy: unknown,
  isActiveUser: (id: string) => Promise<boolean>,
) {
  const v = new Validator(body);
  const data: Prisma.CarrierPolicyUncheckedUpdateInput = { updatedById: userId };
  if (v.has('bandPct')) data.bandPct = new Prisma.Decimal(v.decimal('bandPct', 'the rate band (%)', 0, 25) ?? 0);
  if (v.has('marginFloorPct'))
    data.marginFloorPct = new Prisma.Decimal(v.decimal('marginFloorPct', 'the margin floor (%)', 0, 50) ?? 0);
  if (v.has('invoiceApprovalAbove')) {
    data.invoiceApprovalAbove = new Prisma.Decimal(
      v.money('invoiceApprovalAbove', 'the invoice approval limit', { required: true }) ?? 0,
    );
  }
  if (v.has('backupApproverId')) {
    const id = body.backupApproverId ? String(body.backupApproverId) : null;
    if (id && !(await isActiveUser(id))) v.fail('backupApproverId', 'Choose an active person in your company.');
    data.backupApproverId = id;
  }
  if (v.has('autonomy')) {
    const a = body.autonomy as Record<string, unknown>;
    const next: Record<Agent, number> = { ...DEFAULT_CARRIER_AUTONOMY, ...(currentAutonomy as Record<Agent, number>) };
    if (!a || typeof a !== 'object') v.fail('autonomy', 'Choose a level for each agent.');
    else {
      for (const [k, lv] of Object.entries(a)) {
        if (!AGENTS.includes(k as Agent)) v.fail('autonomy', `Unknown agent "${k}".`);
        else if (![0, 1, 2].includes(Number(lv)))
          v.fail(`autonomy.${k}`, 'Choose suggest only, ask first or act within limits.');
        else next[k as Agent] = Number(lv);
      }
    }
    data.autonomy = next;
  }
  v.done();
  return data;
}
