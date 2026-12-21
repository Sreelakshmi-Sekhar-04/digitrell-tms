import { partyOf } from '../../masters/address.mapper';
import { consignmentOf, lrEntryOf } from '../../documents/lr.mapper';
import { deliveryCodeForCarrier } from '../../trips/delivery-code.service';
import { bookedPackages } from '../../trips/delivery.service';
import { toNumber } from '../../../utils/number.utils';
import type { currentInvoice, podState } from '../../billing/billing.service';
import type { openException } from '../../trips/trip.mapper';
import type { summary } from './load.mapper';
import type { CarrierTrip } from './load.service';
import type { ExtrasMap } from './load.types';

/** Everything the service looked up for one load page (empty for loads that are not this carrier's own). */
export interface LoadDetailParts {
  t: CarrierTrip;
  mine: boolean;
  base: ReturnType<typeof summary>;
  extras: ExtrasMap;
  offer: unknown;
  assign: unknown;
  swapOptions: unknown;
  timeline: unknown;
  photos: unknown;
  billing: unknown;
  pod: ReturnType<typeof podState> | null;
  inv: ReturnType<typeof currentInvoice> | null;
  ex: ReturnType<typeof openException> | null;
  lastReminder: { createdAt: Date } | null;
  activity: unknown;
}

/** The load page as the carrier sees it. The execution block is only given to the carrier that won the load. */
export function toLoadDetail(p: LoadDetailParts) {
  const { t, mine, base, extras, inv, ex, pod, lastReminder } = p;
  const lrDoc = t.documents.find((d) => d.kind === 'LR' && !d.isVoid);
  const ewbDoc = t.documents.find((d) => d.kind === 'EWAY_BILL' && !d.isVoid);
  return {
    ...base,
    pickup: t.pickupAddress
      ? {
          name: t.pickupAddress.name,
          city: t.pickupAddress.city,
          line1: t.pickupAddress.line1,
          // Consignor and consignee details only once the load is this carrier's (LR, e-way bill, delivery).
          party: mine ? partyOf(t.pickupAddress) : null,
        }
      : null,
    drop: t.dropAddress
      ? {
          name: t.dropAddress.name,
          city: t.dropAddress.city,
          line1: mine ? t.dropAddress.line1 : null,
          party: mine ? partyOf(t.dropAddress) : null,
        }
      : null,
    offer: p.offer,
    execution: mine
      ? {
          awardedAmount: toNumber(t.awardedAmount),
          awardedAt: t.awardedAt,
          truckNumber: t.truckNumber,
          driverName: t.driverName,
          driverPhone: t.driverPhone,
          truckId: t.truckId,
          driverId: t.driverId,
          pickupEta: t.pickupEta,
          assignment: p.assign,
          lr: lrDoc
            ? { number: lrDoc.number, issuedAt: lrDoc.createdAt, ewayBill: ewbDoc?.number ?? null, ...lrEntryOf(t) }
            : null,
          consignment: consignmentOf(t),
          deliveryCode: deliveryCodeForCarrier(t),
          eta: t.eta,
          lastLocation: t.lastLocation,
          lastUpdateAt: t.lastUpdateAt,
          deliveredAt: t.deliveredAt,
          goodQty: t.goodQty,
          damagedQty: t.damagedQty,
          shortQty: t.shortQty ?? 0,
          deliveryRemarks: t.deliveryRemarks,
          consigneeRemarks: t.consigneeRemarks,
          booked: bookedPackages(t.materials),
          photos: p.photos,
          receiverContact: t.receiverContact,
          tracking: {
            events: p.timeline,
            reachedPickup: extras.get(t.id)?.pickup ?? false,
            reachedDrop: extras.get(t.id)?.drop ?? false,
            // This carrier's own times, so the form can hint when a new ETA needs a reason.
            eta: t.eta ? t.eta.toISOString() : null,
            promisedEta: t.promisedEta ? t.promisedEta.toISOString() : null,
          },
          swapOptions: p.swapOptions,
          pod: pod && {
            rule: pod.rule,
            uploaded: pod.photo,
            accepted: pod.accepted,
            hardCopy: pod.hardCopy,
            lrNumber: lrDoc?.number ?? null,
          },
          billing: p.billing,
          documents: t.documents.map((d) => ({
            kind: d.kind,
            number: d.number,
            isVoid: d.isVoid,
            validUntil: d.validUntil,
            voidReason: d.voidReason,
            fileUrl: d.kind === 'POD' ? d.fileUrl : null,
          })),
          invoice: inv
            ? {
                number: inv.number,
                freight: toNumber(inv.freight),
                detention: toNumber(inv.detention),
                claimDeduction: toNumber(inv.claimDeduction),
                total: toNumber(inv.total),
                status: inv.status,
                dueDate: inv.dueDate,
                paidAt: inv.paidAt,
                paymentMode: inv.paymentMode,
                paymentRef: inv.paymentRef,
                queryReason: inv.queryReason,
                overdue: ['RECEIVED', 'APPROVED'].includes(inv.status) && inv.dueDate.getTime() < Date.now(),
                lastReminderAt: lastReminder?.createdAt ?? null,
              }
            : null,
          exception: ex
            ? {
                id: ex.id,
                decisionReason: ex.decisionReason,
                kind: ex.kind,
                description: ex.description,
                status: ex.status,
                proposal: ex.proposal,
                createdAt: ex.createdAt,
              }
            : null,
          claims: t.claims.map((c) => ({
            id: c.id,
            number: c.number,
            kind: c.kind,
            qty: c.qty,
            amount: toNumber(c.amount),
            status: c.status,
            description: c.description,
            carrierNote: c.carrierNote,
          })),
        }
      : null,
    activity: p.activity,
  };
}
