import type { Prisma } from '@prisma/client';
import { DEFAULT_LR_TERMS } from '../../../constants/lr.constants';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { HttpError } from '../../../errors/http-error';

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
    transporterId: c.transporterId,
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
  try {
    await prisma.company.update({ where: { id: companyId }, data });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') throw new HttpError(409, 'GSTIN_TAKEN', 'This GSTIN is already registered.');
    throw e;
  }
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
    defaultTerms: DEFAULT_LR_TERMS,
  };
}

const seriesChanged = () =>
  new HttpError(409, 'LR_SERIES_CHANGED', 'The LR series changed while you were editing (an LR was issued). Reload and try again.');

export async function saveLrSeries(
  carrierId: string,
  userId: string,
  input: { prefix: string; nextNumber: number | null; terms?: string | null },
) {
  const { prefix, nextNumber, terms } = input;
  const cur = await prisma.lrSeries.findUnique({ where: { carrierId } });
  if (!cur) {
    try {
      await prisma.lrSeries.create({ data: { carrierId, prefix, nextNumber: nextNumber ?? 1, terms: terms ?? null } });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw seriesChanged();
      throw e;
    }
  } else {
    const used = await prisma.document.count({ where: { kind: 'LR', trip: { carrierId } } });
    if (used > 0 && prefix !== cur.prefix)
      throw new HttpError(409, 'LR_SERIES_LOCKED', 'LRs have been issued under this prefix, so it cannot change. Numbers are never reused.');
    if (used > 0 && nextNumber != null && nextNumber < cur.nextNumber)
      throw new HttpError(409, 'LR_SERIES_LOCKED', `The next number can only go up: LRs up to ${cur.nextNumber - 1} are already issued.`);
    // Compare-and-swap on what was read: an LR issued meanwhile moves nextNumber, so this write then changes nothing.
    const done = await prisma.lrSeries.updateMany({
      where: { carrierId, prefix: cur.prefix, nextNumber: cur.nextNumber },
      data: { prefix, ...(nextNumber != null ? { nextNumber } : {}), ...(terms !== undefined ? { terms } : {}) },
    });
    if (done.count === 0) throw seriesChanged();
  }
  await audit(userId, 'LR_SERIES_SET', {
    prefix,
    nextNumber,
    ...(terms !== undefined ? { terms: terms ? 'custom' : 'standard' } : {}),
  });
  return lrSeriesView(carrierId);
}
