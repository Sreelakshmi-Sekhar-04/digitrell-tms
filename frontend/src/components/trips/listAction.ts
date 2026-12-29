import type { TripSummary } from '@/types/trip.types';

/** What the shipper has to do on a shipment, from the status and next step the list already has; null when nothing. */
export function shipperAction(t: Pick<TripSummary, 'status' | 'nextStep'>): string | null {
  const step = t.nextStep;
  if (/^Award pending approval/.test(step)) return 'Approve';
  if (t.status === 'QUOTES_RECEIVED') return 'Compare quotes';
  if (t.status === 'QUOTES_REQUESTED' && /^No (carrier accepted|quotes received)/.test(step)) return 'Decide';
  if (t.status === 'DELIVERED' && step === 'Review the POD') return 'Review POD';
  if (t.status === 'INVOICED' && /^Approve invoice/.test(step)) return 'Approve';
  if (t.status === 'INVOICED' && /^Pay by/.test(step)) return 'Record payment';
  if (t.status === 'ON_HOLD' && /^(Approve or reject|Delivery refused)/.test(step)) return 'Decide';
  return null;
}
