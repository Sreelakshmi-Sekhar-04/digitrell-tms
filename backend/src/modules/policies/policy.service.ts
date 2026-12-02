import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { DEFAULT_AUTONOMY } from './policy.constants';
import { toPolicyView } from './policy.mapper';
import { parsePolicyUpdate } from './policy.validation';

/** Every shipper has a policy row; it is created with defaults on first read. */
export async function getPolicy(companyId: string) {
  return (
    (await prisma.shipperPolicy.findUnique({ where: { companyId } })) ??
    prisma.shipperPolicy.create({ data: { companyId, autonomy: DEFAULT_AUTONOMY } })
  );
}

export async function getPolicyView(companyId: string) {
  return { policy: toPolicyView(await getPolicy(companyId)) };
}

export async function updatePolicy(companyId: string, userId: string, body: Record<string, unknown>) {
  const before = await getPolicy(companyId);
  const input = parsePolicyUpdate(body, before);
  const p = await prisma.shipperPolicy.update({
    where: { companyId },
    data: { ...input, paymentApprovalAbove: new Prisma.Decimal(input.paymentApprovalAbove), updatedById: userId },
  });
  await audit(userId, 'POLICY_UPDATED', {
    before: toPolicyView(before),
    after: toPolicyView(p),
  } as unknown as Prisma.InputJsonValue);
  return { policy: toPolicyView(p) };
}
