/**
 * One-line review of each carrier from THIS shipper's own trip history with it (never another shipper's data), shown
 * beside the carrier on the booking card. It is the same record the booking page shows (trips/carrier-history.service):
 * the most serious warning that crossed its threshold, else nothing; a carrier with no shipments yet says so.
 */
import { prisma } from '../../lib/prisma';
import { carrierHistory } from '../trips/carrier-history.service';

export interface CarrierNote {
  note: string;
  warn: boolean;
}

export async function carrierNotes(companyId: string, carrierIds: string[]): Promise<Map<string, CarrierNote>> {
  const out = new Map<string, CarrierNote>();
  const history = await carrierHistory(prisma, companyId, carrierIds);
  for (const [id, h] of history) {
    if (h.warnings.length) out.set(id, { note: h.warnings[0]!.text, warn: true });
    else if (!h.shipments) out.set(id, { note: 'No history with you yet', warn: false });
  }
  return out;
}
