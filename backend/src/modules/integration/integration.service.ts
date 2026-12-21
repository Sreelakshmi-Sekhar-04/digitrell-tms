import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { acceptOffer, declineOffer, expireOffers } from '../tender/tender.service';
import {
  claimResponse,
  delivered,
  invoiceRaised,
  podReceived,
  trackingEvent,
  truckConfirmed,
} from '../billing/billing.service';
import { proposeFix, reportException, resolveException, type Proposal } from '../trips/exception.service';
import { CLEARED } from '../trips/delivery-code.service';

async function tripByNumber(number: string) {
  const trip = await prisma.trip.findUnique({ where: { number } });
  if (!trip) throw notFound(`No shipment ${number}.`);
  return trip;
}

/** Carrier agent: the offered carrier accepts or passes. The amount is always the contract rate. */
export async function answerOffer(input: {
  number: string;
  carrierId: string;
  reason: string | null;
  accept: boolean;
}) {
  const trip = await tripByNumber(input.number);
  if (input.accept) await acceptOffer(trip.id, input.carrierId, 'integration');
  else await declineOffer(trip.id, input.carrierId, 'integration', input.reason ?? undefined);
}

/** Test tool (non-production only): make the current offer's response time pass now, then move offers on. */
export async function expireQuotes(number: string) {
  if (env.isProduction) throw notFound();
  const trip = await tripByNumber(number);
  const past = new Date(Date.now() - 1000);
  await prisma.quote.updateMany({ where: { tripId: trip.id, status: 'REQUESTED' }, data: { respondBy: past } });
  await prisma.trip.update({ where: { id: trip.id }, data: { quoteDeadline: past } });
  return expireOffers();
}

/** Test tool (non-production only): age an award past the undo window. */
export async function ageAward(number: string) {
  if (env.isProduction) throw notFound();
  const trip = await tripByNumber(number);
  await prisma.trip.update({ where: { id: trip.id }, data: { awardedAt: new Date(Date.now() - 3600_000) } });
}

/** Carrier module: truck and driver confirmed; documents agent issues LR and e-way bill. */
export async function confirmTruck(number: string, input: Parameters<typeof truckConfirmed>[1]) {
  const trip = await tripByNumber(number);
  await truckConfirmed(trip.id, input);
}

/** Driver / tracking: Reached pickup / Loaded / location / Reached drop. */
export async function recordTracking(
  number: string,
  input: { type: Parameters<typeof trackingEvent>[1]; location: string | null; eta: Date | null },
) {
  const trip = await tripByNumber(number);
  await trackingEvent(trip.id, input.type, input.location, input.eta);
}

/**
 * Test tool (non-production only): delivered without the consignee's code. In production a delivery is only
 * recorded with the code, the consignee's link, or the shipper's own confirmation (delivery-code.service.ts).
 */
export async function confirmDelivery(number: string, input: Parameters<typeof delivered>[1]) {
  if (env.isProduction) throw notFound();
  const trip = await tripByNumber(number);
  await prisma.trip.update({
    where: { id: trip.id },
    data: { ...CLEARED, deliveryCheckedAt: new Date(), deliveryCheckedBy: 'INTEGRATION' },
  });
  await delivered(trip.id, input);
}

/** Driver sends the signed-LR photo; the POD agent reports whether its QR matched the LR. */
export async function receivePod(number: string, input: Parameters<typeof podReceived>[1]) {
  const trip = await tripByNumber(number);
  await podReceived(trip.id, input);
}

export async function findClaim(claimNumber: string) {
  const claim = await prisma.claim.findUnique({ where: { number: claimNumber } });
  if (!claim) throw notFound(`No claim ${claimNumber}.`);
  return claim;
}

/** Carrier accepts or disputes a claim. */
export const respondToClaim = (claimId: string, input: { accept: boolean; note: string | null }) =>
  claimResponse(claimId, input.accept, input.note);

/** Carrier billing: invoice for a trip. */
export async function raiseInvoice(number: string, input: Parameters<typeof invoiceRaised>[1]) {
  const trip = await tripByNumber(number);
  await invoiceRaised(trip.id, input);
}

/** Driver / exception agent: a problem on the road. Returns the id of the newest exception on the trip. */
export async function reportTripException(
  number: string,
  input: { kind: Parameters<typeof reportException>[1]; description: string; proposal: Proposal | null },
) {
  const trip = await tripByNumber(number);
  await reportException(trip.id, input.kind, input.description, input.proposal);
  const ex = await prisma.tripException.findFirst({ where: { tripId: trip.id }, orderBy: { createdAt: 'desc' } });
  return ex?.id;
}

/** Exception agent: a (new) fix proposal, e.g. after the shipper rejected the first one. */
export const proposeExceptionFix = (exceptionId: string, proposal: Proposal) => proposeFix(exceptionId, proposal);

/** Carrier carried out the fix: back on the road. */
export const resolveExceptionFix = (exceptionId: string, input: Parameters<typeof resolveException>[1]) =>
  resolveException(exceptionId, input);
