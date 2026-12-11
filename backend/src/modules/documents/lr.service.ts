import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError } from '../../errors/http-error';
import { loadTrip } from '../tender/tender.service';
import { buildPrefill, ensureDraft, missingOf, resolveLr } from './lr-content.service';

/**
 * The carrier issues the LR (lorry receipt) once it has assigned a truck and driver.
 * TRUCK_CONFIRMED → READY_FOR_PICKUP. The number comes from the carrier's own LrSeries
 * (`LrSeries.carrierId` = the carrier company id) and is never reused.
 */

export interface LrActor {
  id: string;
  name: string;
}
const wrongState = (m: string) => new HttpError(409, 'WRONG_STATE', m);

/** The LR can be voided and reissued only before the trip is on the road. */
export const LR_EDITABLE = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP'] as const;

const activeOf = <T extends { kind: string; isVoid: boolean }>(docs: T[], kind: string) =>
  docs.find((d) => d.kind === kind && !d.isVoid);

/** Normalises an optional e-way bill number; returns an error message when it is not 12 digits. */
export function readEwayBill(raw: unknown): { value: string | null; error?: string } {
  const n = typeof raw === 'string' ? raw.replace(/\s+/g, '') : '';
  if (!n) return { value: null };
  return /^\d{12}$/.test(n) ? { value: n } : { value: null, error: 'An e-way bill number has 12 digits.' };
}

const lrNumberOf = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;

/** Next LR number: prefix and counter move together in one transaction; numbers are never reused. */
async function nextLrNumber(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], companyId: string) {
  const s = await tx.lrSeries.findUnique({ where: { carrierId: companyId } });
  if (!s) throw new HttpError(409, 'NO_LR_SERIES', 'Set your LR series first in Company profile › LR series.');
  const row = await tx.lrSeries.update({ where: { carrierId: companyId }, data: { nextNumber: { increment: 1 } } });
  return lrNumberOf(row.prefix, row.nextNumber - 1);
}

/** Issue the LR (and the e-way bill record when its number is given) and make the trip ready for pickup. */
export async function issueLr(
  tripId: string,
  carrierCompanyId: string,
  by: LrActor | string,
  o: {
    ewayBill?: string | null;
    replaces?: { id: string; reason: string };
    number?: string;
    /** Refuse (409 LR_INCOMPLETE) when critical LR data is missing. Off for the integration stand-ins. */
    strict?: boolean;
  } = {},
) {
  const actor: LrActor =
    typeof by === 'string'
      ? {
          id: by,
          name: (await prisma.user.findUnique({ where: { id: by }, select: { name: true } }))?.name ?? 'A carrier user',
        }
      : by;
  const trip = await loadTrip(tripId);
  if (trip.carrierId !== carrierCompanyId) throw new HttpError(404, 'NOT_FOUND', 'Shipment not found.');
  const { replaces } = o;
  if (replaces ? !(LR_EDITABLE as readonly string[]).includes(trip.status) : trip.status !== 'TRUCK_CONFIRMED') {
    throw wrongState(
      replaces
        ? 'The LR can be voided and reissued only before the trip is on the road.'
        : 'The LR can be issued once a truck and driver are assigned.',
    );
  }
  if (!replaces && activeOf(trip.documents, 'LR')) throw wrongState('An LR is already issued for this shipment.');
  const eway = o.ewayBill ?? null;
  // The full LR as it will print, frozen below in Document.snapshot so later master edits never change it.
  const draft = await ensureDraft(trip, carrierCompanyId);
  const pre = await buildPrefill(trip, draft);
  if (eway) pre.eway.number = eway;
  const content = resolveLr(trip, draft, pre);
  const missing = missingOf(content);
  if (o.strict && missing.length)
    throw new HttpError(
      409,
      'LR_INCOMPLETE',
      `The LR cannot be issued yet. Missing: ${missing.join(', ')}.`,
      undefined,
      { missing, details: { missing } },
    );
  const lrNumber = await prisma.$transaction(async (tx) => {
    const number = o.number ?? (await nextLrNumber(tx, carrierCompanyId));
    const snapshot = {
      ...content,
      number,
      issuedAt: new Date().toISOString(),
      issuedBy: actor.name,
      shipperId: trip.shipperId,
    };
    const created = await tx.document.create({
      data: { tripId: trip.id, kind: 'LR', number, issuedById: actor.id, snapshot },
    });
    if (replaces) {
      await tx.document.update({
        where: { id: replaces.id },
        data: {
          isVoid: true,
          voidReason: replaces.reason,
          voidedById: actor.id,
          voidedAt: new Date(),
          replacedById: created.id,
        },
      });
    }
    const oldEway = activeOf(trip.documents, 'EWAY_BILL');
    if (eway && oldEway?.number !== eway) {
      if (oldEway)
        await tx.document.update({
          where: { id: oldEway.id },
          data: { isVoid: true, voidedById: actor.id, voidedAt: new Date() },
        });
      await tx.document.create({
        data: { tripId: trip.id, kind: 'EWAY_BILL', number: eway, issuedById: actor.id, validUntil: draft.ewayValidUntil },
      });
    }
    await tx.trip.update({ where: { id: trip.id }, data: { status: 'READY_FOR_PICKUP', lastUpdateAt: new Date() } });
    return number;
  });
  const ewayShown = eway ?? activeOf(trip.documents, 'EWAY_BILL')?.number ?? 'to follow';
  await audit(actor.id, 'DOCUMENTS_ISSUED', { lr: lrNumber, ewayBill: ewayShown, by: actor.name }, { tripId: trip.id });
  if (replaces) {
    await audit(
      actor.id,
      'LR_VOIDED',
      { voided: trip.documents.find((x) => x.id === replaces.id)?.number, replacedBy: lrNumber, by: actor.name },
      { tripId: trip.id, reason: replaces.reason },
    );
  }
  return lrNumber;
}

/** Void the current LR and issue a new number. Only before the trip is in transit; the reason is required. */
export async function reissueLr(
  tripId: string,
  carrierCompanyId: string,
  by: LrActor | string,
  o: { reason: string; ewayBill?: string | null; strict?: boolean },
) {
  const trip = await loadTrip(tripId);
  if (trip.carrierId !== carrierCompanyId) throw new HttpError(404, 'NOT_FOUND', 'Shipment not found.');
  const cur = activeOf(trip.documents, 'LR');
  if (!cur) throw wrongState('There is no LR to void.');
  return issueLr(tripId, carrierCompanyId, by, {
    ewayBill: o.ewayBill,
    strict: o.strict,
    replaces: { id: cur.id, reason: o.reason },
  });
}

// The printable LR is rebuilt from the frozen snapshot (lr-html.service.ts); kept exported here for older imports.
export { lrHtml } from './lr-html.service';
