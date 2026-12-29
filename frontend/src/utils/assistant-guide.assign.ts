import { api, ApiError } from '@/lib/api';
import { hasRole } from '@/utils/carrier.utils';
import { CARRIER_CAN } from '@/constants/assistant.constants';
import type { GuideBlock, GuideIntent, GuideOption } from '@/types/assistant.types';
import type { LoadDetail } from '@/types/carrier.types';
import type { SessionUser } from '@/types/auth.types';

/**
 * The carrier chat's one-tap steps: accept an offer and assign the suggested truck and driver. They call the same
 * endpoints as the Accept button and the Assign form (so role, compliance, busy and leave checks are the server's) and
 * say the server's own refusal when it refuses. Pass keeps its confirm card.
 */
type Who = SessionUser | null;
export interface DirectReply {
  content: string;
  guide?: GuideBlock;
}

const getLoad = (id: string) => api<{ load: LoadDetail }>(`/carrier/loads/${encodeURIComponent(id)}`).then((r) => r.load);
const said = (e: unknown) => (e instanceof ApiError && e.body.message ? e.body.message : 'That did not work just now. Try again, or open the shipment.');
/** "Ravi Kumar" -> "Ravi K." */
export const shortName = (n: string) => {
  const p = n.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[p.length - 1]![0]!.toUpperCase()}.` : p[0] ?? n;
};
const FLEET: GuideOption = { label: 'View fleet availability', intent: { kind: 'cFleet' } };

/** The assign step of a load that was just won: the suggested pair named in the line, or why there is none. */
export function assignStep(l: LoadDetail, user: Who): DirectReply | null {
  if (l.panel !== 'won' || !hasRole(user, ...CARRIER_CAN.assign)) return null;
  const a = l.execution?.assignment;
  const s = a?.suggested;
  const t = s && a.trucks.find((x) => x.id === s.truckId);
  const d = s && a.drivers.find((x) => x.id === s.driverId);
  if (!s || !t || !d) return { content: `No free truck and driver for **${l.number}** on that day.`, guide: { options: [FLEET] } };
  const assign: GuideIntent = { kind: 'nAssign', id: l.id, truckId: t.id, driverId: d.id };
  return {
    content: `Assign truck for **${l.number}**: **${t.number}** + **${shortName(d.name)}** (suggested)`,
    guide: {
      visible: 3,
      options: [
        { label: 'Assign', intent: assign },
        { label: 'Change', intent: { kind: 'cAssign', id: l.id, direct: true } },
        { label: 'Later', intent: { kind: 'nLater' } },
      ],
    },
  };
}

/** Accept now (no card), then the assign step at once. */
export async function acceptNow(id: string, user: Who): Promise<DirectReply> {
  const l = await getLoad(id);
  if (!hasRole(user, ...CARRIER_CAN.answer)) return { content: `You can't answer **${l.number}**. Ask the owner or a traffic manager.` };
  try {
    await api(`/carrier/loads/${encodeURIComponent(id)}/accept`, { method: 'POST' });
  } catch (e) {
    return { content: `Couldn't accept **${l.number}**: ${said(e)}`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
  }
  // On a broadcast, accepting sends a quote at the contract rate; the shipper still has to award it.
  if (l.offer?.mode === 'BROADCAST') return { content: `Quote sent for **${l.number}**. You'll hear when the shipper decides.`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
  const next = assignStep(await getLoad(id), user);
  return next ? { content: `Accepted **${l.number}**\n${next.content}`, guide: next.guide } : { content: `Accepted **${l.number}**`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
}

/** The assign step for a load, on request (after an award the chat learned of). */
export async function assignStepFor(id: string, user: Who): Promise<DirectReply> {
  const l = await getLoad(id);
  return assignStep(l, user) ?? { content: `**${l.number}** needs no truck now (${l.label}).`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
}

/** Assign exactly this truck and driver (the same call as the Assign form). */
export async function assignNow(i: Extract<GuideIntent, { kind: 'nAssign' }>): Promise<DirectReply> {
  const l = await getLoad(i.id);
  const a = l.execution?.assignment;
  const t = a?.trucks.find((x) => x.id === i.truckId);
  const d = a?.drivers.find((x) => x.id === i.driverId);
  try {
    await api(`/carrier/loads/${encodeURIComponent(i.id)}/assign`, { method: 'POST', json: { truckId: i.truckId, driverId: i.driverId } });
  } catch (e) {
    return { content: `Couldn't assign **${l.number}**: ${said(e)}`, guide: { options: [{ label: 'Change', intent: { kind: 'cAssign', id: i.id, direct: true } }, { label: 'View', intent: { kind: 'cLoad', id: i.id } }] } };
  }
  return { content: `Assigned **${t?.number ?? 'truck'}** + **${d ? shortName(d.name) : 'driver'}** to **${l.number}**`, guide: { visible: 3, options: [{ label: 'Issue LR', intent: { kind: 'cForm', id: i.id, form: 'lr' } }, { label: 'Later', intent: { kind: 'nLater' } }, { label: 'View', intent: { kind: 'cLoad', id: i.id } }] } };
}

export const laterReply = (): DirectReply => ({ content: 'OK. Assign it any time from Shipments.', guide: { options: [{ label: 'View shipments', intent: { kind: 'cShipments' } }] } });
