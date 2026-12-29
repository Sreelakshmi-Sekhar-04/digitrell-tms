import { api, ApiError } from '@/lib/api';
import { hasRole } from '@/utils/carrier.utils';
import { prettyPhone } from '@/utils/format.utils';
import { CARRIER_CAN } from '@/constants/assistant.constants';
import type { GuideBlock, GuideIntent, GuideOption } from '@/types/assistant.types';
import type { Driver, LoadDetail, NoSuggestion } from '@/types/carrier.types';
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
const withBold = (no: NoSuggestion) =>
  no.names.reduce((text, n) => text.replace(n, `**${n}**`), [no.message, no.advice].filter(Boolean).join(' '));
const FLEET: GuideOption = { label: 'View fleet availability', intent: { kind: 'cFleet' } };

/**
 * After an assignment: what to say when the driver will not see it now, and the one-tap invite. Null when the driver
 * signs in to the app already, or the user may not invite (same roles as the invite route).
 */
export async function loginGap(loadId: string, user: Who): Promise<{ text: string; invite: GuideOption } | null> {
  if (!hasRole(user, ...CARRIER_CAN.assign)) return null;
  try {
    const driverId = (await getLoad(loadId)).execution?.driverId;
    if (!driverId) return null;
    const d = (await api<{ drivers: Driver[] }>('/carrier/drivers')).drivers.find((x) => x.id === driverId);
    if (!d || d.login === 'ACTIVE') return null;
    const name = shortName(d.name);
    return {
      text:
        d.login === 'INVITED'
          ? `**${name}** has not joined the app yet. They will see this trip once they do. A new link stops the old one working.`
          : `**${name}** has no app login, so they were not notified.`,
      invite: { label: 'Invite driver to the app', intent: { kind: 'nInvite', id: loadId, driverId, name } },
    };
  } catch {
    return null; // the assignment stands: without the login state the chat says nothing
  }
}

/** The same, as its own message: after an assignment confirmed on a card. */
export async function loginGapReply(loadId: string, number: string, user: Who): Promise<DirectReply | null> {
  const gap = await loginGap(loadId, user);
  return gap && { content: `**${number}**: ${gap.text}`, guide: { options: [gap.invite, { label: 'View', intent: { kind: 'cLoad', id: loadId } }] } };
}

/** "Invite driver to the app": the same call as the driver drawer. The link stays out of the message text. */
export async function inviteNow(i: Extract<GuideIntent, { kind: 'nInvite' }>): Promise<DirectReply> {
  // Issue LR only while the shipment is waiting for one (an invite can also follow a swap on the road).
  const waiting = await getLoad(i.id).then((l) => l.panel === 'assigned', () => false);
  const options: GuideOption[] = [...(waiting ? [{ label: 'Issue LR', intent: { kind: 'cForm', id: i.id, form: 'lr' } } as GuideOption] : []), { label: 'View', intent: { kind: 'cLoad', id: i.id } }];
  try {
    const r = await api<{ invitePath: string; phone: string }>(`/carrier/drivers/${encodeURIComponent(i.driverId)}/invite`, { method: 'POST', json: { onlyIfNotJoined: true } });
    return {
      content: `Invite link for **${i.name}**. Copy it and send it to them. It works once and expires in 7 days. They sign in with ${prettyPhone(r.phone)}.`,
      guide: { invite: { url: `${window.location.origin}${r.invitePath}`, again: { label: 'Make a new link', intent: i } }, options },
    };
  } catch (e) {
    if (e instanceof ApiError && e.body.code === 'ALREADY_JOINED')
      return {
        content: `**${i.name}** is already on the app. To reset their password, use Fleet > Drivers.`,
        guide: { options, links: [{ label: 'Open Drivers', href: '/carrier/fleet?tab=drivers' }] },
      };
    return { content: `Couldn't invite **${i.name}**: ${said(e)}`, guide: { options } };
  }
}

/** The assign step of a load that was just won: the suggested pair named in the line, or why there is none. */
export function assignStep(l: LoadDetail, user: Who): DirectReply | null {
  if (l.panel !== 'won' || !hasRole(user, ...CARRIER_CAN.assign)) return null;
  const a = l.execution?.assignment;
  const s = a?.suggested;
  const t = s && a.trucks.find((x) => x.id === s.truckId);
  const d = s && a.drivers.find((x) => x.id === s.driverId);
  if (!s || !t || !d) {
    const no = a?.noSuggestion;
    const open = (no?.trips ?? []).map((x): GuideOption => ({ label: `Open ${x.number}`, intent: { kind: 'cLoad', id: x.id } }));
    return {
      content: no ? `No truck to assign to **${l.number}** yet. ${withBold(no)}` : `No free truck and driver for **${l.number}**.`,
      guide: { visible: open.length + 1, options: [...open, FLEET] },
    };
  }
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
    // A second Accept (e.g. a notice that arrived late) for an offer this carrier already won is a success, not a refusal.
    const again = e instanceof ApiError && e.body.code === 'OFFER_CLOSED' ? await getLoad(id).catch(() => null) : null;
    const won = again && again.panel === 'won' ? assignStep(again, user) : null;
    if (won) return { content: `Already accepted **${l.number}**\n${won.content}`, guide: won.guide };
    if (again && again.panel === 'won') return { content: `Already accepted **${l.number}**`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
    return { content: `Couldn't accept **${l.number}**: ${said(e)}`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }, { label: 'View shipments', intent: { kind: 'cShipments' } }] } };
  }
  const after = await getLoad(id);
  // On a broadcast request the acceptance is a quote at the contract rate: the shipper still picks the carrier.
  if (after.panel === 'quoted')
    return { content: `Quote sent for **${after.number}** at your contract rate. The shipper will choose a carrier, and I'll tell you here.`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
  const next = assignStep(after, user);
  return next ? { content: `Accepted **${l.number}**\n${next.content}`, guide: next.guide } : { content: `Accepted **${l.number}**`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
}

/** The assign step for a load, on request (after an award the chat learned of). */
export async function assignStepFor(id: string, user: Who): Promise<DirectReply> {
  const l = await getLoad(id);
  return assignStep(l, user) ?? { content: `**${l.number}** needs no truck now (${l.label}).`, guide: { options: [{ label: 'View', intent: { kind: 'cLoad', id } }] } };
}

/** Assign exactly this truck and driver (the same call as the Assign form). */
export async function assignNow(i: Extract<GuideIntent, { kind: 'nAssign' }>, user: Who): Promise<DirectReply> {
  const l = await getLoad(i.id);
  const a = l.execution?.assignment;
  const t = a?.trucks.find((x) => x.id === i.truckId);
  const d = a?.drivers.find((x) => x.id === i.driverId);
  try {
    await api(`/carrier/loads/${encodeURIComponent(i.id)}/assign`, { method: 'POST', json: { truckId: i.truckId, driverId: i.driverId } });
  } catch (e) {
    return { content: `Couldn't assign **${l.number}**: ${said(e)}`, guide: { options: [{ label: 'Change', intent: { kind: 'cAssign', id: i.id, direct: true } }, { label: 'View', intent: { kind: 'cLoad', id: i.id } }] } };
  }
  const gap = await loginGap(i.id, user);
  const options: GuideOption[] = [{ label: 'Issue LR', intent: { kind: 'cForm', id: i.id, form: 'lr' } }, ...(gap ? [gap.invite] : []), { label: 'Later', intent: { kind: 'nLater' } }, { label: 'View', intent: { kind: 'cLoad', id: i.id } }];
  const done = `Assigned **${t?.number ?? 'truck'}** + **${d ? shortName(d.name) : 'driver'}** to **${l.number}**`;
  return { content: gap ? `${done}\n${gap.text}` : done, guide: { visible: options.length, options } };
}

export const laterReply = (): DirectReply => ({ content: 'OK. Assign it any time from Shipments.', guide: { options: [{ label: 'View shipments', intent: { kind: 'cShipments' } }] } });
