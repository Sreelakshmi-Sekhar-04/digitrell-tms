'use client';

import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { onDataChange, setChatOpen, type DataChange } from '@/lib/dataSync';
import { localId, type useAssistantChat } from '@/hooks/useAssistantChat';
import { assignStep, loginGap, shortName } from '@/utils/assistant-guide.assign';
import { statusLabel } from '@/utils/assistant-groups.utils';
import { carrierDocs, kindOf, shipperDocs } from '@/utils/assistant-docs.utils';
import type { ChatDoc, ChatMessage, GuideBlock, GuideChip, GuideOption } from '@/types/assistant.types';
import type { LoadDetail } from '@/types/carrier.types';
import type { TripDetail } from '@/types/trip.types';
import type { SessionUser } from '@/types/auth.types';

type Chat = ReturnType<typeof useAssistantChat>;
const MAX_FOLLOWED = 12;

/** What the chat last knew of one shipment, and what the next step would need. */
interface Snap {
  key: string;
  number: string;
  load?: LoadDetail;
  trip?: TripDetail;
  /** The shipment's documents when this was read, to tell which one is new. */
  docs: ChatDoc[];
}

const docSig = (docs: ChatDoc[]) => docs.map((d) => `${d.key}=${d.label}`).join(',');
const loadKey = (l: LoadDetail, docs: ChatDoc[]) => `${l.panel}|${l.execution?.truckId ?? ''}|${l.execution?.lr?.number ?? ''}|${l.label}|${docSig(docs)}`;
const tripKey = (t: TripDetail, docs: ChatDoc[]) => `${t.status}|${t.canAward ? 1 : 0}|${t.canBroadcast ? 1 : 0}|${docSig(docs)}`;

/** The shipment ids a message's choices (or the message itself) are about. */
function idsOf(m: ChatMessage): string[] {
  const out = new Set<string>();
  if (m.tripId) out.add(m.tripId);
  const g = m.guide;
  if (g) {
    const opts: GuideOption[] = [...(g.options ?? []), ...(g.nav ?? [])];
    const chips: GuideChip[] = [...(g.chips ?? []), ...(g.list ?? [])];
    for (const o of [...opts, ...chips]) {
      const i = o.intent as { kind?: string; id?: string } | undefined;
      if (i?.id && /^(nAccept|nAssign|nAssignStep|cAssign|cLoad|cForm|cFix|shipment)$/.test(i.kind ?? '')) out.add(i.id);
    }
  }
  return [...out];
}

const isAcceptChip = (o: { intent?: unknown }, id: string) => (o.intent as { kind?: string; id?: string } | undefined)?.kind === 'nAccept' && (o.intent as { id?: string }).id === id;
const isAssignChip = (o: { intent?: unknown }, id: string) => {
  const i = o.intent as { kind?: string; id?: string } | undefined;
  return !!i && i.id === id && /^(nAssign|nAssignStep|cAssign)$/.test(i.kind ?? '');
};
const isAnswerChip = (o: { intent?: unknown }, number: string) => {
  const a = (o.intent as { kind?: string; action?: { kind: string; args: Record<string, unknown> } } | undefined);
  return a?.kind === 'cPrepare' && /^(ACCEPT|PASS|DECLINE|QUOTE|AWARD|BROADCAST)/.test(a.action?.kind ?? '') && [a.action?.args.number, a.action?.args.trip].includes(number);
};

/** The block without the choices that no longer apply (null when nothing was removed). */
function without(g: GuideBlock, drop: (o: { intent?: unknown; label: string }) => boolean, id: string): GuideBlock | null {
  let removed = false;
  const keep = <T extends { intent?: unknown; label: string }>(xs: T[] | undefined) => {
    if (!xs) return xs;
    const k = xs.filter((x) => !drop(x));
    if (k.length !== xs.length) removed = true;
    return k;
  };
  const next: GuideBlock = { ...g, options: keep(g.options), chips: keep(g.chips), list: keep(g.list) };
  if (!removed) return null;
  if (!next.options?.length && !next.chips?.length && !next.list?.length) next.options = [{ label: 'View', intent: { kind: 'cLoad', id } }];
  return next;
}

/**
 * Keeps the chat in step with the web app and the other side. Whenever a shipment the chat is following changes
 * (a page, another tab, the other side), it reads that shipment again and
 *  1. takes live choices that no longer apply out of the old messages (an Accept already answered on a page), and
 *  2. when the change was made on a page (this tab or another), adds ONE short follow-up with the next step.
 * It only adds the follow-up in the tab where the chat is open and visible, once per change, when the user is not busy.
 * The chat's own steps and the notification poll's changes only refresh: those already say what happened.
 */
export function useAssistantSync(chat: Chat, user: SessionUser | null, open: boolean, ready: boolean, quiet: () => boolean) {
  const carrier = user?.companyType === 'CARRIER';
  const latest = useRef({ chat, user, open, quiet, carrier });
  latest.current = { chat, user, open, quiet, carrier };
  const known = useRef(new Map<string, Snap>());
  const told = useRef(new Set<string>());
  const queue = useRef<{ key: string; msg: ChatMessage }[]>([]);
  const checking = useRef(false);
  const again = useRef<{ ids: Set<string>; announce: boolean; docs: boolean } | null>(null);

  useEffect(() => setChatOpen(open), [open]);
  useEffect(() => () => setChatOpen(false), []);

  const read = async (id: string): Promise<Snap | null> => {
    try {
      if (latest.current.carrier) {
        const l = (await api<{ load: LoadDetail }>(`/carrier/loads/${encodeURIComponent(id)}`)).load;
        const docs = carrierDocs(l);
        return { key: loadKey(l, docs), number: l.number, load: l, docs };
      }
      const t = (await api<{ trip: TripDetail }>(`/trips/${encodeURIComponent(id)}`)).trip;
      const docs = shipperDocs(t);
      return { key: tripKey(t, docs), number: t.number, trip: t, docs };
    } catch {
      return null; // gone or not ours: the chat leaves it alone
    }
  };

  const followed = () => {
    const ids: string[] = [];
    for (const m of [...latest.current.chat.messages].reverse()) for (const id of idsOf(m)) if (!ids.includes(id)) ids.push(id);
    return ids.slice(0, MAX_FOLLOWED);
  };

  /** Takes the choices that no longer apply out of every message about this shipment. */
  const refreshCards = (id: string, s: Snap) => {
    const { chat: c } = latest.current;
    for (const m of c.messages) {
      if (!m.guide || m.chosen?.length || !idsOf(m).includes(id)) continue;
      let drop: ((o: { intent?: unknown; label: string }) => boolean) | null = null;
      let line = '';
      if (s.load) {
        const l = s.load;
        const staleAccept = l.panel !== 'offer';
        const staleAssign = l.panel !== 'won';
        if (staleAccept || staleAssign) {
          drop = (o) => (staleAccept && (isAcceptChip(o, id) || isAnswerChip(o, l.number))) || (staleAssign && isAssignChip(o, id));
          line = l.panel === 'won' ? 'Accepted on the Shipments page' : l.execution?.truckId ? `Truck assigned: ${l.execution.truckNumber ?? ''}`.trim() : `Now: ${l.label}`;
        }
      } else if (s.trip) {
        const t = s.trip;
        drop = (o) => (!t.canAward && isAnswerChip(o, t.number) && /Award/i.test(o.label)) || (!t.canBroadcast && isAnswerChip(o, t.number) && /Broadcast/i.test(o.label));
        line = `Now: ${statusLabel(t.status)}`;
      }
      if (!drop) continue;
      const g = without(m.guide, drop, id);
      if (g) c.patchMessage(m.id, { guide: g, content: m.content.includes(line) ? m.content : `${m.content}\n${line}`, keepLive: m.keepLive });
    }
  };

  /** One short follow-up for what changed, with the next step. */
  const followUp = async (id: string, before: Snap, now: Snap): Promise<{ content: string; guide: GuideBlock } | null> => {
    const u = latest.current.user;
    if (now.load && before.load) {
      const l = now.load;
      const view: GuideOption = { label: 'View', intent: { kind: 'cLoad', id } };
      if (l.panel === 'won' && before.load.panel !== 'won') {
        const next = assignStep(l, u);
        const how = before.load.panel === 'offer' ? 'accepted on the Shipments page' : 'won';
        return next ? { content: `**${l.number}** ${how}\n${next.content}`, guide: next.guide ?? { options: [view] } } : { content: `**${l.number}** ${how}`, guide: { options: [view] } };
      }
      const truck = l.execution?.truckId;
      if (truck && truck !== before.load.execution?.truckId) {
        const ex = l.execution!;
        const gap = await loginGap(id, u);
        const done = `Truck assigned for **${l.number}**: **${ex.truckNumber ?? 'truck'}** + **${ex.driverName ? shortName(ex.driverName) : 'driver'}**`;
        return {
          content: gap ? `${done}\n${gap.text}` : done,
          guide: { visible: 3, options: [{ label: 'Issue LR', intent: { kind: 'cForm', id, form: 'lr' } }, ...(gap ? [gap.invite] : []), view] },
        };
      }
      if (l.panel !== before.load.panel) return { content: `**${l.number}** · ${l.label}${l.nextStep ? `\nNext: ${l.nextStep}` : ''}`, guide: { options: [view] } };
      return null;
    }
    if (now.trip && before.trip && now.trip.status !== before.trip.status) {
      return { content: `**${now.trip.number}** is now **${statusLabel(now.trip.status)}**`, guide: { options: [{ label: 'View', intent: { kind: 'shipment', id } }] } };
    }
    return null;
  };

  /** One short line for a new document, with its buttons. */
  const docsFollowUp = (id: string, now: Snap, fresh: ChatDoc[]): { content: string; guide: GuideBlock } => {
    const no = now.number;
    const k = kindOf(fresh[0]!);
    const l0 = `**${fresh[0]!.label}**`;
    const what = k === 'LR' ? `${l0} issued` : k === 'POD' ? `${l0} uploaded` : k === 'INVOICE' ? `${l0} sent` : 'New documents';
    const view: GuideOption = now.load ? { label: 'View', intent: { kind: 'cLoad', id } } : { label: 'View', intent: { kind: 'shipment', id } };
    return { content: `${what} for **${no}**`, guide: { docs: fresh, options: [view] } };
  };

  const visible = () => latest.current.open && typeof document !== 'undefined' && document.visibilityState === 'visible';

  const drain = () => {
    const { chat: c, quiet: q } = latest.current;
    if (!queue.current.length || !visible() || !q()) return;
    const items = queue.current.splice(0);
    c.appendLocal(items.map((x) => x.msg), { background: true });
  };

  const check = async (ids: Set<string>, announce: boolean, own = false, docsOk = false) => {
    if (checking.current) {
      const a = again.current;
      again.current = { ids: new Set([...(a?.ids ?? []), ...ids]), announce: (a?.announce ?? false) || announce, docs: (a?.docs ?? false) || docsOk };
      return;
    }
    checking.current = true;
    try {
      for (const id of ids) {
        const now = await read(id);
        if (!now) continue;
        const before = known.current.get(id);
        known.current.set(id, now);
        if (!before?.key || before.key === now.key) continue;
        if (!own) refreshCards(id, now); // the chat's own step already ticked its choice
        if (!visible()) continue;
        // A document that is new (LR issued, POD uploaded, invoice sent) comes with View and Download, from a page or the chat.
        const fresh = docsOk ? now.docs.filter((d) => !d.void && !before.docs.some((b) => b.key === d.key && b.label === d.label)) : [];
        let f = announce ? await followUp(id, before, now) : null;
        if (fresh.length) f = f ? { ...f, guide: { ...f.guide, docs: fresh } } : docsFollowUp(id, now, fresh);
        const key = `${id}|${now.key}`;
        if (!f || told.current.has(key)) continue;
        told.current.add(key);
        queue.current.push({
          key,
          msg: { id: localId('g'), role: 'assistant', content: f.content, status: 'done', trips: [], at: new Date().toISOString(), tripId: id, guide: f.guide, keepLive: true },
        });
      }
    } finally {
      checking.current = false;
      drain();
      const a = again.current;
      again.current = null;
      if (a) void check(a.ids, a.announce, false, a.docs);
    }
  };

  // Learn what the chat is following (silently), so a later change has something to compare with.
  const messages = chat.messages;
  useEffect(() => {
    if (!ready || !user) return;
    for (const id of followed()) {
      if (known.current.has(id)) continue;
      known.current.set(id, { key: '', number: '', docs: [] }); // placeholder: not read twice
      void read(id).then((s) => {
        if (s) known.current.set(id, s);
        else known.current.delete(id);
      });
    }
  }, [messages, ready, user]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !user) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let batch: DataChange[] = [];
    const flush = () => {
      timer = null;
      const list = batch;
      batch = [];
      const mine = new Set(followed());
      const ids = new Set<string>();
      for (const c of list) {
        if (c.id) {
          if (mine.has(c.id)) ids.add(c.id);
        } else mine.forEach((i) => ids.add(i));
      }
      if (!ids.size) return;
      // Follow-ups only for a change made on a page of this app (here or in another tab), never for the chat's own steps
      // or what the notification poll saw (those have their own message).
      const announce = list.some((c) => c.source === 'page' || (c.via === 'tab' && c.source !== 'remote')) && !list.some((c) => c.source === 'chat' && c.via !== 'tab');
      void check(ids, announce, list.some((c) => c.source === 'chat' && c.via !== 'tab'), list.some((c) => c.source !== 'remote'));
    };
    const off = onDataChange((c) => {
      batch.push(c);
      if (!timer) timer = setTimeout(flush, 300);
    });
    const t = setInterval(drain, 500);
    const onVis = () => document.visibilityState === 'visible' && drain();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      off();
      clearInterval(t);
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [ready, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}
