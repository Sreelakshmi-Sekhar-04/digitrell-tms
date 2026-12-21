import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError } from '../../errors/http-error';
import { loadTrip } from '../tender/tender.service';
import { shortTitle, tellShipper } from '../notifications/notification.service';
import { NOTICE } from '../notifications/notification.kinds';
import { tellDriverLr } from '../notifications/driver-notice';

/**
 * The carrier issues the LR (lorry receipt) once it has assigned a truck and driver.
 * TRUCK_CONFIRMED → READY_FOR_PICKUP. The number comes from the carrier's own LrSeries
 * (`LrSeries.carrierId` = the carrier company id) and is never reused.
 */

/** Carrier's additions to the LR; a field left undefined keeps its stored value. */
export interface LrEntry {
  ewayValidUntil?: Date | null;
  chargedWeightKg?: number | null;
  branch?: string | null;
  remarks?: string | null;
}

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
  o: { ewayBill?: string | null; replaces?: { id: string; reason: string }; number?: string; lr?: LrEntry } = {},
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
  const lr = o.lr ?? {};
  const lrNumber = await prisma.$transaction(async (tx) => {
    const number = o.number ?? (await nextLrNumber(tx, carrierCompanyId));
    const created = await tx.document.create({ data: { tripId: trip.id, kind: 'LR', number, issuedById: actor.id } });
    if (replaces) {
      const voided = await tx.document.updateMany({
        where: { id: replaces.id, isVoid: false },
        data: {
          isVoid: true,
          voidReason: replaces.reason,
          voidedById: actor.id,
          voidedAt: new Date(),
          replacedById: created.id,
        },
      });
      if (voided.count !== 1) throw wrongState('This LR was just changed by someone else. Reload and check it.');
    }
    const oldEway = activeOf(trip.documents, 'EWAY_BILL');
    if (eway && oldEway?.number !== eway) {
      if (oldEway)
        await tx.document.update({
          where: { id: oldEway.id },
          data: { isVoid: true, voidedById: actor.id, voidedAt: new Date() },
        });
      await tx.document.create({
        data: {
          tripId: trip.id,
          kind: 'EWAY_BILL',
          number: eway,
          issuedById: actor.id,
          validUntil: lr.ewayValidUntil ?? null,
        },
      });
    } else if (oldEway && lr.ewayValidUntil !== undefined) {
      await tx.document.update({ where: { id: oldEway.id }, data: { validUntil: lr.ewayValidUntil } });
    }
    // Only one concurrent issue can move the trip on; the loser throws and its LR number and documents roll back.
    const moved = await tx.trip.updateMany({
      where: { id: trip.id, status: { in: replaces ? [...LR_EDITABLE] : ['TRUCK_CONFIRMED'] } },
      data: {
        status: 'READY_FOR_PICKUP',
        lastUpdateAt: new Date(),
        ...(lr.chargedWeightKg !== undefined ? { chargedWeightKg: lr.chargedWeightKg } : {}),
        ...(lr.branch !== undefined ? { lrBranch: lr.branch } : {}),
        ...(lr.remarks !== undefined ? { lrRemarks: lr.remarks } : {}),
      },
    });
    if (moved.count !== 1) throw wrongState('This LR was just changed by someone else. Reload and check it.');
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
  await tellShipper(trip.shipperId, {
    kind: replaces ? NOTICE.LR_REISSUED : NOTICE.LR_ISSUED,
    tripId: trip.id,
    title: shortTitle(`${trip.number} ${replaces ? 'LR reissued' : 'LR issued'}: ${lrNumber}`),
    body: replaces ? 'The earlier LR number is void.' : undefined,
  });
  await tellDriverLr(trip.driverId, trip, lrNumber);
  return lrNumber;
}

/** Void the current LR and issue a new number. Only before the trip is in transit; the reason is required. */
export async function reissueLr(
  tripId: string,
  carrierCompanyId: string,
  by: LrActor | string,
  o: { reason: string; ewayBill?: string | null; lr?: LrEntry },
) {
  const trip = await loadTrip(tripId);
  if (trip.carrierId !== carrierCompanyId) throw new HttpError(404, 'NOT_FOUND', 'Shipment not found.');
  const cur = activeOf(trip.documents, 'LR');
  if (!cur) throw wrongState('There is no LR to void.');
  return issueLr(tripId, carrierCompanyId, by, {
    ewayBill: o.ewayBill,
    lr: o.lr,
    replaces: { id: cur.id, reason: o.reason },
  });
}

/** Printable lorry receipt (HTML). */
export { lrHtml } from './lr.html';
