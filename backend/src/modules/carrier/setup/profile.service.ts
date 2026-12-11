import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';

export async function profileView(companyId: string) {
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const missing = [
    !c.gstin && 'GSTIN',
    !c.pan && 'PAN',
    !c.gstOption && 'GST option',
    !c.bankAccountNo && 'bank account',
  ].filter(Boolean) as string[];
  return {
    name: c.name,
    phone: c.phone,
    address: c.address,
    gstin: c.gstin,
    pan: c.pan,
    gstOption: c.gstOption,
    tdsDeclared: c.tdsDeclared,
    tdsDeclaredAt: c.tdsDeclaredAt,
    bankAccountName: c.bankAccountName,
    bankAccountNo: c.bankAccountNo,
    bankIfsc: c.bankIfsc,
    missing,
  };
}

/** The PAN on the company record (null when not set yet). */
export async function currentPan(companyId: string) {
  return (await prisma.company.findUniqueOrThrow({ where: { id: companyId } })).pan;
}

export async function updateProfile(companyId: string, userId: string, data: Prisma.CompanyUpdateInput) {
  await prisma.company.update({ where: { id: companyId }, data });
  await audit(userId, 'CARRIER_PROFILE_UPDATED', { changes: Object.keys(data) });
  return profileView(companyId);
}

// ---------- LR series (the carrier numbers its own lorry receipts; the prefix and counter are locked once used) ----------

export async function lrSeriesView(carrierId: string) {
  const s = await prisma.lrSeries.findUnique({ where: { carrierId } });
  if (!s) return null;
  const used = await prisma.document.count({ where: { kind: 'LR', trip: { carrierId } } });
  return {
    prefix: s.prefix,
    nextNumber: s.nextNumber,
    preview: `${s.prefix}-${String(s.nextNumber).padStart(6, '0')}`,
    inUse: used > 0,
    terms: s.terms,
    bookingBranch: s.bookingBranch,
    defaultRisk: s.defaultRisk,
  };
}

export async function saveLrSeries(
  carrierId: string,
  userId: string,
  input: {
    prefix: string;
    nextNumber: number | null;
    terms?: string | null;
    bookingBranch?: string | null;
    defaultRisk?: string | null;
  },
) {
  const { prefix, nextNumber, ...settings } = input;
  await prisma.lrSeries.upsert({
    where: { carrierId },
    update: { prefix, ...(nextNumber != null ? { nextNumber } : {}), ...settings },
    create: { carrierId, prefix, nextNumber: nextNumber ?? 1, ...settings },
  });
  await audit(userId, 'LR_SERIES_SET', { prefix, nextNumber, settings: Object.keys(settings) });
  return lrSeriesView(carrierId);
}
