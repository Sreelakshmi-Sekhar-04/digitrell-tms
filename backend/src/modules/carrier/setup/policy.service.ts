import { Prisma } from '@prisma/client';
import { INTERNAL_USER } from '../../../constants/permission.constants';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { DEFAULT_CARRIER_AUTONOMY } from '../../../constants/carrier.constants';
import { rolesOf } from '../../../utils/carrier.utils';
import { toNumber } from '../../../utils/number.utils';

/** The carrier's policy row, created with defaults the first time it's needed. */
export async function getCarrierPolicy(companyId: string) {
  return (
    (await prisma.carrierPolicy.findUnique({ where: { companyId } })) ??
    prisma.carrierPolicy.create({ data: { companyId, autonomy: DEFAULT_CARRIER_AUTONOMY } })
  );
}

export async function policyView(companyId: string) {
  const p = await getCarrierPolicy(companyId);
  const approvers = await prisma.user.findMany({
    where: { companyId, isActive: true, ...INTERNAL_USER },
    orderBy: { name: 'asc' },
  });
  return {
    bandPct: toNumber(p.bandPct),
    marginFloorPct: toNumber(p.marginFloorPct),
    invoiceApprovalAbove: toNumber(p.invoiceApprovalAbove),
    maxAdvancePct: toNumber(p.maxAdvancePct),
    advanceApprovalAbove: toNumber(p.advanceApprovalAbove),
    backupApproverId: p.backupApproverId,
    autonomy: { ...DEFAULT_CARRIER_AUTONOMY, ...(p.autonomy as Record<string, number>) },
    approvers: approvers.map((u) => ({ id: u.id, name: u.name, roles: rolesOf(u) })),
    updatedAt: p.updatedAt,
  };
}

/** True when the id is an active person in this company. */
export async function isActiveUser(companyId: string, id: string) {
  return !!(await prisma.user.findFirst({ where: { id, companyId, isActive: true, ...INTERNAL_USER } }));
}

export async function updateCarrierPolicy(
  companyId: string,
  userId: string,
  current: Awaited<ReturnType<typeof getCarrierPolicy>>,
  data: Prisma.CarrierPolicyUncheckedUpdateInput,
) {
  await prisma.carrierPolicy.update({ where: { companyId }, data });
  await audit(userId, 'CARRIER_POLICY_UPDATED', {
    changes: Object.keys(data).filter((k) => k !== 'updatedById'),
    before: {
      bandPct: current.bandPct.toString(),
      marginFloorPct: current.marginFloorPct.toString(),
      invoiceApprovalAbove: current.invoiceApprovalAbove.toString(),
      maxAdvancePct: current.maxAdvancePct.toString(),
      advanceApprovalAbove: current.advanceApprovalAbove.toString(),
      autonomy: current.autonomy as Prisma.InputJsonValue,
    },
  });
  return policyView(companyId);
}
