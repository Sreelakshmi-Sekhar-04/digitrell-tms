import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, forbidden } from '../../errors/http-error';
import { loadTrip } from '../tender/tender.service';
import { activeForLr, requirementFor } from '../eway/eway.query';
import { normaliseVehicle } from '../eway/eway.rules';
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
  chargedWeightKg?: number | null;
  branch?: string | null;
  remarks?: string | null;
}

export interface LrActor {
  id: string;
  name: string;
  roles?: string[];
}

/** The owner's reason for issuing the LR without a required e-way bill. */
export interface EwbOverride {
  reason: string;
}
const wrongState = (m: string) => new HttpError(409, 'WRONG_STATE', m);

/** The LR can be voided and reissued only before the trip is on the road. */
export const LR_EDITABLE = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP'] as const;

const activeOf = <T extends { kind: string; isVoid: boolean }>(docs: T[], kind: string) =>
  docs.find((d) => d.kind === kind && !d.isVoid);

/** A typed e-way bill number (spaces allowed): 12 digits, or none. Used by the carrier chat's Issue LR. */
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

/**
 * The e-way bill readiness gate. Returns the override to store (owner only) or null when nothing is overridden.
 * An invoice whose requirement is unknown (no value) never blocks; a trip already overridden is not asked again.
 */
async function ewbGate(trip: Awaited<ReturnType<typeof loadTrip>>, actor: LrActor, ov: EwbOverride | null) {
  if (trip.ewbOverrideAt) return null;
  const truck = normaliseVehicle(trip.truckNumber);
  const { perInvoice } = await requirementFor(trip);
  const blocking = perInvoice.filter(
    (r) =>
      r.required === true &&
      !trip.ewayBills.some((e) => e.invoiceId === r.invoiceId && e.status === 'ACTIVE' && e.vehicleNo === truck),
  );
  if (!blocking.length) return null;
  if (ov) {
    if (!actor.roles?.includes('OWNER'))
      throw forbidden('Only the owner can issue the LR without a required e-way bill.');
    return ov;
  }
  const fields = Object.fromEntries(
    blocking.map((r) => [
      `invoice.${r.invoiceNumber}`,
      `Invoice ${r.invoiceNumber} needs an e-way bill on ${trip.truckNumber ?? 'the assigned truck'} before the LR.`,
    ]),
  );
  throw new HttpError(
    409,
    'EWB_REQUIRED',
    'Generate the e-way bill for each invoice that needs one, on this truck, before issuing the LR.',
    fields,
  );
}

/**
 * Issue the LR and make the trip ready for pickup. Every invoice that needs an e-way bill must have an ACTIVE one on the
 * trip's truck (EWB_REQUIRED otherwise); the owner can override with a reason. The LR shows the ACTIVE e-way bills.
 */
export async function issueLr(
  tripId: string,
  carrierCompanyId: string,
  by: LrActor | string,
  o: { replaces?: { id: string; reason: string }; number?: string; lr?: LrEntry; ewbOverride?: EwbOverride | null } = {},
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
  const lr = o.lr ?? {};
  const override = await ewbGate(trip, actor, o.ewbOverride ?? null);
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
    // E-way bills live in EwayBill now (see ewbGate above); the LR no longer writes EWAY_BILL documents.
    // Only one concurrent issue can move the trip on; the loser throws and its LR number and documents roll back.
    const moved = await tx.trip.updateMany({
      where: { id: trip.id, status: { in: replaces ? [...LR_EDITABLE] : ['TRUCK_CONFIRMED'] } },
      data: {
        status: 'READY_FOR_PICKUP',
        lastUpdateAt: new Date(),
        ...(override
          ? { ewbOverrideReason: override.reason, ewbOverrideById: actor.id, ewbOverrideAt: new Date() }
          : {}),
        ...(lr.chargedWeightKg !== undefined ? { chargedWeightKg: lr.chargedWeightKg } : {}),
        ...(lr.branch !== undefined ? { lrBranch: lr.branch } : {}),
        ...(lr.remarks !== undefined ? { lrRemarks: lr.remarks } : {}),
      },
    });
    if (moved.count !== 1) throw wrongState('This LR was just changed by someone else. Reload and check it.');
    return number;
  });
  const numbers = activeForLr(trip).map((e) => e.number);
  const ewayShown = numbers.length ? numbers.join(', ') : 'to follow';
  await audit(actor.id, 'DOCUMENTS_ISSUED', { lr: lrNumber, ewayBill: ewayShown, by: actor.name }, { tripId: trip.id });
  if (override)
    await audit(
      actor.id,
      'EWB_REQUIREMENT_OVERRIDDEN',
      { owner: actor.name, lr: lrNumber },
      { tripId: trip.id, reason: override.reason },
    );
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
  o: { reason: string; lr?: LrEntry; ewbOverride?: EwbOverride | null },
) {
  const trip = await loadTrip(tripId);
  if (trip.carrierId !== carrierCompanyId) throw new HttpError(404, 'NOT_FOUND', 'Shipment not found.');
  const cur = activeOf(trip.documents, 'LR');
  if (!cur) throw wrongState('There is no LR to void.');
  return issueLr(tripId, carrierCompanyId, by, {
    lr: o.lr,
    ewbOverride: o.ewbOverride,
    replaces: { id: cur.id, reason: o.reason },
  });
}

/** Printable lorry receipt (HTML). */
export { lrHtml } from './lr.html';
