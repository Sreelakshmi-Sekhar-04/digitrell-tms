/** The "Documents" step of the guided chat, for the shipper and the carrier (read-only; nothing here changes data). */
import { api } from '@/lib/api';
import { carrierDocs, carrierReceipts, docsMessage, shipperDocs } from '@/utils/assistant-docs.utils';
import type { GuideBlock, GuideIntent, GuideOption } from '@/types/assistant.types';
import type { LoadDetail, LoadSummary } from '@/types/carrier.types';
import type { TripDetail } from '@/types/trip.types';

type Reply = { tripId?: string; trip?: { number: string }; content: string; guide?: GuideBlock };
type DocsIntent = Extract<GuideIntent, { kind: 'docs' }>;
const MENU: GuideOption = { label: 'Main menu', intent: { kind: 'menu' } };

const notFound = (q: string | undefined, target: 'shipment' | 'load'): Reply => ({
  content: q ? `I couldn't find a shipment for “${q}”. Type the shipment number, like SH-1042.` : 'Which shipment? Type its number, like SH-1042.',
  guide: { search: { placeholder: 'Shipment number', target }, nav: [MENU] },
});

/** Shipper: the documents of one trip, by id or by number. */
export async function shipperDocsStep(i: DocsIntent): Promise<Reply> {
  let id = i.id;
  if (!id) {
    if (!i.q) return notFound(undefined, 'shipment');
    const res = await api<{ trips: { id: string; number: string }[] }>(`/trips?${new URLSearchParams({ days: '0', tab: 'all', q: i.q })}`);
    const hit = res.trips.find((t) => t.number.toLowerCase() === i.q!.trim().toLowerCase()) ?? (res.trips.length === 1 ? res.trips[0] : undefined);
    if (!hit) return notFound(i.q, 'shipment');
    id = hit.id;
  }
  const t = (await api<{ trip: TripDetail }>(`/trips/${encodeURIComponent(id)}`)).trip;
  return docsMessage(id, t.number, shipperDocs(t), i.only, [MENU], [{ label: 'View', intent: { kind: 'shipment', id } }]);
}

/** Carrier: the documents of one load, by id or by number, with the driver expense receipts. */
export async function carrierDocsStep(i: DocsIntent, canBill: boolean): Promise<Reply> {
  let id = i.id;
  if (!id) {
    if (!i.q) return notFound(undefined, 'load');
    const res = await api<{ loads: LoadSummary[] }>(`/carrier/loads?group=all&q=${encodeURIComponent(i.q)}`);
    const hit = res.loads.find((l) => l.number.toLowerCase() === i.q!.trim().toLowerCase()) ?? (res.loads.length === 1 ? res.loads[0] : undefined);
    if (!hit) return notFound(i.q, 'load');
    id = hit.id;
  }
  const l = (await api<{ load: LoadDetail }>(`/carrier/loads/${encodeURIComponent(id)}`)).load;
  const receipts = await carrierReceipts(l.number);
  return docsMessage(id, l.number, carrierDocs(l, receipts, canBill), i.only, [MENU], [{ label: 'View', intent: { kind: 'cLoad', id } }]);
}
