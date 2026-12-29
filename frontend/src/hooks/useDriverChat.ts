'use client';

/**
 * The driver's guided chat: one General chat and one chat per trip. There is no AI: everything is read from, and sent to,
 * /api/driver and /api/notifications only. A message belongs to the chat it was made in, and an update typed in a trip's
 * chat acts on that trip only. The chat survives a page refresh (sessionStorage, this tab, per user).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShipmentChats } from '@/hooks/useShipmentChats';
import { api, ApiError, tokenStore } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DRIVER_NOTICE_KINDS, DRIVER_NOTICE_LINES, STEP_LABELS } from '@/constants/driver.constants';
import { driverDocs, kindOf } from '@/utils/assistant-docs.utils';
import { FEED_EVENT } from '@/utils/assistant-offer.carrier';
import { readSnapshot, SNAPSHOT_PREFIX, writeSnapshot, type Snapshot } from '@/utils/assistant-persist.utils';
import { docRequest } from '@/utils/assistant-talk/phrases';
import { acknowledge } from '@/utils/driver.api';
import { parseDriverText } from '@/utils/driver-chat.utils';
import { GENERAL, namedTrips, toChatTrip, tripLine, type DriverChatTrip, type DriverMsg, type NoticeMsg, type StepRequest } from '@/utils/driver-chats.utils';
import type { ChatDoc, ChatMessage } from '@/types/assistant.types';
import type { DriverExpense, DriverTrip, DriverTripRow } from '@/types/driver.types';
import type { NotificationFeed, NotificationItem } from '@/types/notification.types';

let counter = 0;
const nid = () => `d${Date.now().toString(36)}-${++counter}`;
const now = () => new Date().toISOString();
const failed = (err: unknown) => (err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');

/** A short, human line for a notice. The notice title carries the trip number and the details. */
const noticeText = (n: NotificationItem) => `${DRIVER_NOTICE_LINES[n.kind] ?? 'New notice.'} ${n.title}`.trim();

/** The driver's own expenses with receipts (the API returns only this driver's). */
const myExpenses = () => api<{ expenses: DriverExpense[] }>('/driver/expenses').then((r) => r.expenses).catch(() => [] as DriverExpense[]);
const docKey = (d: ChatDoc) => `${d.key}=${d.label}`;
const snapshotKey = (userId: string) => `${SNAPSHOT_PREFIX}driver.v1.${userId}`;
const markServerRead = (id: string) => void api(`/notifications/${id}/read`, { method: 'POST' }).catch(() => undefined);
const notYours = (number: string) => `${number} is not one of your trips any more, so there is nothing to update here.`;
const DONE_LEAD = 'Done. Your transporter and the shipper are told.';

interface Saved {
  seen: string[];
  trips: Record<string, DriverChatTrip>;
  known: Record<string, string[]>;
  scrolls: [string, number][];
}

export function useDriverChat({ open, onRestore }: { open: boolean; onRestore: (open: boolean) => void }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const first = (user?.name ?? '').split(' ')[0];
  const chats = useShipmentChats();
  const { openKey, drafts, scrolls, openChat, setDraft, restore } = chats;
  const [msgs, setMsgs] = useState<DriverMsg[]>([]);
  const [trips, setTrips] = useState<Record<string, DriverChatTrip>>({});
  const [details, setDetails] = useState<Record<string, DriverTrip>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [thinking, setThinking] = useState<string | null>(null);

  const msgsRef = useRef<DriverMsg[]>([]);
  msgsRef.current = msgs;
  const tripsRef = useRef<Record<string, DriverChatTrip>>({});
  const openKeyRef = useRef<string | null>(null);
  openKeyRef.current = openKey;
  const openRef = useRef(open);
  openRef.current = open;
  const seen = useRef<Set<string>>(new Set());
  /** The documents each trip had when the chat last looked: a new one comes with View and Download. */
  const known = useRef<Record<string, string[]>>({});
  /** The first load is done. Until then it alone reads the feed, so a notice is not said twice or out of order. */
  const loaded = useRef(false);

  const push = useCallback((...m: DriverMsg[]) => {
    msgsRef.current = [...msgsRef.current, ...m];
    setMsgs((x) => [...x, ...m]);
  }, []);
  const bot = (chat: string, text: string, open?: { id: string; number: string }): DriverMsg => ({ id: nid(), chat, role: 'bot', kind: 'text', text, at: now(), ...(open ? { open } : {}) });
  const me = (chat: string, text: string): DriverMsg => ({ id: nid(), chat, role: 'me', text, at: now() });

  /** The driver's trips and their details. A trip no longer listed stays known, marked as gone. */
  const loadTrips = useCallback(async () => {
    const { trips: rows } = await api<{ trips: DriverTripRow[] }>('/driver/trips');
    const got = await Promise.all(rows.map((r) => api<{ trip: DriverTrip }>(`/driver/trips/${r.id}`).then((x) => x.trip).catch(() => null)));
    const meta: Record<string, DriverChatTrip> = {};
    for (const t of Object.values(tripsRef.current)) meta[t.id] = { ...t, group: 'gone', status: null, label: null };
    for (const r of rows) meta[r.id] = toChatTrip(r);
    const detail: Record<string, DriverTrip> = {};
    got.forEach((t) => t && (detail[t.id] = t));
    tripsRef.current = meta;
    setTrips(meta);
    setDetails(detail);
    return { rows, detail };
  }, []);

  /** The trip's line, with its step choices drawn under it. */
  const stepsMsg = async (chat: string, t: DriverTrip, text: string, request?: StepRequest): Promise<DriverMsg> => {
    const docs = driverDocs(t, await myExpenses());
    const before = known.current[t.id];
    const fresh = before ? docs.filter((d) => !before.includes(docKey(d))) : [];
    known.current[t.id] = docs.map(docKey);
    // A step typed in a chat the driver has since left is only offered, never done behind their back.
    const act = request && openKeyRef.current === chat ? request : undefined;
    return { id: nid(), chat, role: 'bot', kind: 'steps', tripId: t.id, line: tripLine(t), text, at: now(), ...(act ? { request: act } : {}), ...(fresh.length ? { docs: fresh } : {}) };
  };

  const currentRow = (rows: DriverTripRow[]) => rows.find((t) => t.group === 'current') ?? rows.find((t) => t.group === 'upcoming') ?? null;

  /** "What next?" in a chat: that trip's chat is about it, General about the current trip. */
  const askNext = async (chat: string, lead?: string): Promise<DriverMsg> => {
    const { rows, detail } = await loadTrips();
    const id = chat === GENERAL ? currentRow(rows)?.id : chat;
    const t = id ? detail[id] : undefined;
    if (!t) {
      if (chat !== GENERAL) return bot(chat, `${lead ? lead + ' ' : ''}${notYours(tripsRef.current[chat]?.number ?? 'This trip')}`);
      return bot(chat, `${lead ? lead + ' ' : ''}You have no trip right now. I will tell you when one comes.`);
    }
    return stepsMsg(chat, t, `${lead ? lead + ' ' : ''}${tripLine(t)} What next?`);
  };

  /** On opening a chat: its "What next?" is asked again when it is missing, out of date or older than the last notice. */
  const ensureSteps = async (chat: string, rows: DriverTripRow[], detail: Record<string, DriverTrip>) => {
    const id = chat === GENERAL ? currentRow(rows)?.id : chat;
    const t = id ? detail[id] : undefined;
    if (!t) return;
    const stale = () => {
      const mine = msgsRef.current.filter((m) => m.chat === chat);
      let at = -1;
      mine.forEach((m, i) => m.role === 'bot' && m.kind === 'steps' && (at = i));
      const last = mine[at];
      if (!last || last.role !== 'bot' || last.kind !== 'steps') return true;
      return last.line !== tripLine(t) || mine.slice(at + 1).some((m) => m.role === 'bot' && m.kind === 'notice');
    };
    if (!stale()) return;
    const m = await stepsMsg(chat, t, `${tripLine(t)} What next?`);
    if (stale()) push(m);
  };

  const refreshOpen = async (chat: string | null) => {
    try {
      const { rows, detail } = await loadTrips();
      if (chat) await ensureSteps(chat, rows, detail);
    } catch (err) {
      if (chat) push(bot(chat, failed(err)));
    }
  };

  /** Notices in the driver's own list that the chat has not said yet, each for its trip's chat. */
  const takeNotices = useCallback((feed: NotificationFeed): NoticeMsg[] => {
    const fresh = feed.notifications
      .filter((n) => !n.read && DRIVER_NOTICE_KINDS.includes(n.kind) && !seen.current.has(n.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const extra: Record<string, DriverChatTrip> = {};
    const out = fresh.map((n): NoticeMsg => {
      seen.current.add(n.id);
      const chat = n.tripId ?? GENERAL;
      // A trip that is not in the driver's list (taken off them): its chat can be read, with no steps.
      if (n.tripId && !tripsRef.current[n.tripId]) {
        const number = /\b[A-Z]{2,5}-\d+\b/.exec(n.title)?.[0] ?? 'Trip';
        extra[n.tripId] = { id: n.tripId, number, route: '', status: null, label: null, group: 'gone' };
      }
      const watching = openRef.current && openKeyRef.current === chat;
      if (watching) markServerRead(n.id);
      return { id: nid(), chat, role: 'bot', kind: 'notice', text: noticeText(n), notice: { id: n.id, kind: n.kind, tripId: n.tripId, title: n.title, body: null, read: n.read, createdAt: n.createdAt }, done: false, unread: !watching, at: n.createdAt };
    });
    if (Object.keys(extra).length) {
      tripsRef.current = { ...tripsRef.current, ...extra };
      setTrips(tripsRef.current);
    }
    return out;
  }, []);

  // First load: put a saved chat back, else greet; then add the notices not said yet.
  useEffect(() => {
    if (!userId) return;
    let live = true;
    (async () => {
      const snap = readSnapshot(snapshotKey(userId));
      if (snap) {
        const saved = snap.talk as Saved;
        msgsRef.current = snap.messages as unknown as DriverMsg[];
        setMsgs(msgsRef.current);
        seen.current = new Set(saved.seen);
        tripsRef.current = saved.trips;
        setTrips(saved.trips);
        known.current = saved.known;
        scrolls.current = new Map(saved.scrolls);
        restore(snap.chat ?? null, snap.drafts ?? {});
        openKeyRef.current = snap.chat ?? null;
        onRestore(snap.open);
      }
      try {
        // Trips first: listing them writes any missing "assigned" notice, which the feed below then carries.
        const { rows, detail } = await loadTrips();
        const feed = await api<NotificationFeed>('/notifications');
        if (!live) return;
        const notices = takeNotices(feed);
        if (snap) {
          push(...notices);
          if (openKeyRef.current) await ensureSteps(openKeyRef.current, rows, detail);
        } else {
          const next = await askNext(GENERAL);
          if (!live) return;
          push(bot(GENERAL, `Hi ${first}. I can help you update your trips.${notices.length ? ' You have new notices.' : ''}`), ...notices, next);
        }
      } catch (err) {
        if (live) setError(failed(err));
      } finally {
        if (live) {
          loaded.current = true;
          setLoading(false);
        }
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // New notices that arrive while the app is open (the bell polls the same feed).
  useEffect(() => {
    const onFeed = async (e: Event) => {
      if (!loaded.current) return; // the next poll brings the same feed again
      const feed = (e as CustomEvent<NotificationFeed>).detail;
      if (!feed.notifications.some((n) => !n.read && DRIVER_NOTICE_KINDS.includes(n.kind) && !seen.current.has(n.id))) return;
      const fresh = await loadTrips().catch(() => null);
      const notices = takeNotices(feed);
      push(...notices);
      const key = openKeyRef.current;
      if (fresh && key && notices.some((n) => n.chat === key)) await ensureSteps(key, fresh.rows, fresh.detail).catch(() => undefined);
    };
    window.addEventListener(FEED_EVENT, onFeed);
    return () => window.removeEventListener(FEED_EVENT, onFeed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [takeNotices, loadTrips, push]);

  // The window was opened again, or a chat was: trips may have changed on the trip screen meanwhile.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current && loaded.current) void refreshOpen(openKeyRef.current);
    wasOpen.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const enter = (key: string) => {
    openKeyRef.current = key;
    openChat(key);
    if (loaded.current) void refreshOpen(key);
  };

  // Notices count as read while their chat is on screen.
  useEffect(() => {
    if (!open || !openKey) return;
    const mine = msgs.filter((m): m is NoticeMsg => m.chat === openKey && m.role === 'bot' && m.kind === 'notice' && m.unread);
    if (!mine.length) return;
    mine.forEach((m) => markServerRead(m.notice.id));
    setMsgs((x) => x.map((m) => (m.chat === openKey && m.role === 'bot' && m.kind === 'notice' && m.unread ? { ...m, unread: false } : m)));
  }, [open, openKey, msgs]);

  // A typed step is done once, when its choices are first shown: never again after moving between chats or a refresh.
  useEffect(() => {
    if (!openKey || !msgs.some((m) => m.chat === openKey && m.role === 'bot' && m.kind === 'steps' && m.request && details[m.tripId])) return;
    setMsgs((x) => x.map((m) => (m.chat === openKey && m.role === 'bot' && m.kind === 'steps' && m.request ? { ...m, request: undefined } : m)));
  }, [openKey, msgs, details]);

  // Kept across a refresh.
  const latest = useRef({ msgs, open, openKey, drafts });
  latest.current = { msgs, open, openKey, drafts };
  const save = useCallback(() => {
    if (!userId || !loaded.current || !tokenStore.get()) return;
    const l = latest.current;
    const messages = l.msgs.map((m) => (m.role === 'bot' && m.kind === 'steps' ? { ...m, request: undefined } : m));
    const talk: Saved = { seen: [...seen.current], trips: tripsRef.current, known: known.current, scrolls: [...scrolls.current] };
    writeSnapshot(snapshotKey(userId), { v: 1, conversationId: null, open: l.open, draft: '', messages: messages as unknown as ChatMessage[], talk, chat: l.openKey, drafts: l.drafts } satisfies Snapshot);
  }, [userId, scrolls]);
  useEffect(() => {
    const timer = setTimeout(save, 200);
    return () => clearTimeout(timer);
  });
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [save]);

  const settle = (id: string) => setMsgs((x) => x.map((m) => (m.id === id && m.role === 'bot' && m.kind === 'notice' ? { ...m, done: true } : m)));

  const ackNotice = async (m: NoticeMsg, echo = true, chat = m.chat) => {
    settle(m.id);
    if (echo) push(me(chat, 'Acknowledge'));
    try {
      const { tripId, kind, id } = m.notice;
      const assigned = kind === 'DRIVER_ASSIGNED' && !!tripId && tripsRef.current[tripId]?.group !== 'gone';
      if (assigned) await acknowledge(tripId!);
      await api(`/notifications/${id}/read`, { method: 'POST' });
      const text = assigned ? 'Done. Your transporter knows you have seen it.' : 'Noted.';
      const number = tripId ? tripsRef.current[tripId]?.number : undefined;
      push(bot(chat, chat === GENERAL && number ? `${number}: ${text}` : text));
      if (assigned) await loadTrips().catch(() => undefined);
    } catch (err) {
      push(bot(chat, failed(err)));
    }
  };

  const viewNotice = (m: NoticeMsg) => {
    settle(m.id);
    markServerRead(m.notice.id);
  };

  /** One trip's documents: the chat's trip, the one named, or the current one. Only the driver's own trips are readable. */
  const showDocs = async (chat: string, only: ReturnType<typeof docRequest>) => {
    const { rows, detail } = await loadTrips();
    const row =
      chat !== GENERAL
        ? rows.find((x) => x.id === chat)
        : only?.q
          ? rows.find((x) => x.number.toLowerCase() === only.q!.toLowerCase())
          : (currentRow(rows) ?? rows[0]);
    const t = row && detail[row.id];
    if (!t) {
      push(bot(chat, chat !== GENERAL ? notYours(tripsRef.current[chat]?.number ?? 'This trip') : only?.q ? `I can't find ${only.q} among your trips.` : 'You have no trip right now.'));
      return;
    }
    const all = driverDocs(t, await myExpenses());
    const docs = only?.only ? all.filter((d) => kindOf(d) === only.only) : all;
    if (only?.only === 'INVOICE') push(bot(chat, 'Invoices are between your transporter and the shipper. You can see your LR, POD and expense receipts here.'));
    else if (!docs.length) push(bot(chat, `${t.number} has no ${only?.only ? { LR: 'LR', POD: 'POD', EWAY: 'e-way bill', PHOTO: 'photos' }[only.only] : 'documents'} yet.`));
    else push({ id: nid(), chat, role: 'bot', kind: 'docs', text: `${only?.only ? 'Your' : 'Documents for'} ${t.number}`, at: now(), docs });
  };

  const documents = (chat: string) => {
    push(me(chat, 'Documents'));
    scrolls.current.delete(chat);
    void showDocs(chat, null).catch((err) => push(bot(chat, failed(err))));
  };

  const askWhich = (said: string, list: DriverChatTrip[]): DriverMsg => ({
    id: nid(),
    chat: GENERAL,
    role: 'bot',
    kind: 'which',
    text: 'Which trip is this for?',
    at: now(),
    said,
    used: false,
    choices: list.map((t) => ({ id: t.id, label: `${t.number} · ${t.route}` })),
  });

  /** A typed or spoken line, in the chat it was written in. Nothing is done on a guess. */
  const handle = async (chat: string, text: string) => {
    scrolls.current.delete(chat);
    push(me(chat, text));
    setThinking(chat);
    try {
      const general = chat === GENERAL;
      const all = Object.values(tripsRef.current);
      const named = namedTrips(text, all.map((t) => t.number));
      if (!general) {
        const mine = tripsRef.current[chat]?.number;
        const other = named.find((n) => n !== mine);
        if (other) {
          const t = all.find((x) => x.number === other);
          push(
            t
              ? bot(chat, `That names ${other}, and this is the ${mine} chat. I have not changed anything.`, { id: t.id, number: t.number })
              : bot(chat, `I can't find ${other} among your trips. I have not changed anything.`),
          );
          return;
        }
      }
      const doc = docRequest(text);
      if (doc) {
        await showDocs(chat, doc);
        return;
      }
      let intent = parseDriverText(text);
      // Loaded is recorded at once, so only words that clearly say it count; "start" or "left" just offer the button.
      const said = text.toLowerCase();
      const clearlyLoaded = /\b(loaded|loading (is )?(done|over|complete|completed))\b/.test(said) && !/\bnot\b|\?/.test(said);
      if (clearlyLoaded && intent.kind !== 'ack' && !(intent.kind === 'step' && (intent.step === 'problem' || intent.step === 'pod')))
        intent = { kind: 'step', step: 'loaded' };

      if (intent.kind === 'ack') {
        const open = msgsRef.current.filter((m): m is NoticeMsg => m.role === 'bot' && m.kind === 'notice' && !m.done && (general || m.chat === chat));
        const from = [...new Set(open.map((m) => m.chat))];
        if (general && !from.includes(GENERAL) && from.length > 1) push(askWhich(text, from.map((id) => tripsRef.current[id]).filter((t): t is DriverChatTrip => !!t)));
        else if (open.length) {
          // In General its own notices go first.
          const own = open.filter((m) => m.chat === chat);
          await ackNotice((own.length ? own : open).at(-1)!, false, chat);
        }
        else push(bot(chat, 'You have no new notices to acknowledge.'));
        return;
      }
      if (intent.kind === 'greet') {
        const next = await askNext(chat);
        push(bot(chat, `Hi ${first}. I can help you update your trips.`), next);
        return;
      }
      if (intent.kind === 'trip') {
        push(await askNext(chat));
        return;
      }

      const { rows, detail } = await loadTrips();
      let id: string | undefined = chat;
      if (general) {
        if (named.length) {
          id = rows.find((r) => r.number === named[0])?.id;
          if (!id) {
            push(bot(chat, `I can't find ${named[0]} among your trips. I have not changed anything.`));
            return;
          }
        } else {
          const active = rows.filter((r) => r.group !== 'recent');
          if (intent.kind === 'step' && active.length > 1) {
            push(askWhich(text, active.map(toChatTrip)));
            return;
          }
          id = currentRow(rows)?.id;
        }
      }
      const t = id ? detail[id] : undefined;
      if (!t) {
        push(bot(chat, general ? 'You have no trip right now. I will tell you when one comes.' : notYours(tripsRef.current[chat]?.number ?? 'This trip')));
        return;
      }
      const line = tripLine(t);
      if (intent.kind === 'step' && intent.step === 'loaded' && !clearlyLoaded && t.allowed.loaded) {
        push(await stepsMsg(chat, t, `${line} Tap ${STEP_LABELS.loaded} once the goods are on the truck.`));
      } else if (intent.kind === 'step' && t.allowed[intent.step]) {
        push(await stepsMsg(chat, t, `${STEP_LABELS[intent.step]}. ${line}`, { step: intent.step, kind: intent.problem }));
      } else if (intent.kind === 'step') {
        const any = Object.values(t.allowed).some(Boolean);
        push(await stepsMsg(chat, t, `You cannot do "${STEP_LABELS[intent.step]}" right now. ${line} ${any ? 'You can do these now:' : 'There is nothing to update right now.'}`));
      } else {
        push(await stepsMsg(chat, t, `I can help with trip updates. ${line} What next?`));
      }
    } catch (err) {
      push(bot(chat, failed(err)));
    } finally {
      setThinking(null);
    }
  };

  /** A trip was picked for something said in General: that trip's chat opens and takes it from there. */
  const pick = (m: Extract<DriverMsg, { kind: 'which' }>, id: string) => {
    setMsgs((x) => x.map((y) => (y.id === m.id && y.role === 'bot' && y.kind === 'which' ? { ...y, used: true } : y)));
    openKeyRef.current = id;
    openChat(id);
    void handle(id, m.said);
  };

  /** A step button was used and the API accepted it. */
  const stepDone = async (chat: string, tripId: string, said: string, typed: boolean) => {
    if (!typed) push(me(chat, said));
    scrolls.current.delete(chat);
    try {
      if (chat !== GENERAL) {
        push(await askNext(chat, DONE_LEAD));
        return;
      }
      const next = await askNext(GENERAL, DONE_LEAD);
      // General speaks about many trips: say which one changed when the next line is about another.
      const changed = tripsRef.current[tripId]?.number;
      const same = next.role === 'bot' && next.kind === 'steps' && next.tripId === tripId;
      push(same || !changed ? next : { ...next, text: `${changed}: ${next.text}` });
    } catch (err) {
      push(bot(chat, failed(err)));
    }
  };

  return {
    msgs,
    trips,
    details,
    loading,
    error,
    thinking,
    openKey,
    drafts,
    scrolls,
    leftKey: chats.leftKey,
    enter,
    back: chats.back,
    setDraft,
    handle,
    ackNotice,
    viewNotice,
    documents,
    pick,
    stepDone,
  };
}
