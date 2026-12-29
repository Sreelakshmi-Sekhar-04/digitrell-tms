'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useAssistantChat, localId } from '@/hooks/useAssistantChat';
import { useAssistantAttachments } from '@/hooks/useAssistantAttachments';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { GUIDE_MENU } from '@/constants/assistant.constants';
import { carrierMenu } from '@/utils/assistant-guide.carrier';
import { HEAD_BTN_CLASS, TEXT } from '@/constants/assistant.styles';
import { MENU_NAV } from '@/utils/assistant-guide.utils';
import { mergeChips, VISIBLE_CHOICES } from '@/utils/assistant-talk/chips';
import { useAssistantGuide } from '@/hooks/useAssistantGuide';
import { useAssistantTalk } from '@/hooks/useAssistantTalk';
import { useAssistantPersist } from '@/hooks/useAssistantPersist';
import { useAssistantOffers } from '@/hooks/useAssistantOffers';
import { useAssistantSync } from '@/hooks/useAssistantSync';
import { useAuth } from '@/lib/auth';
import { greeting } from '@/utils/carrier.utils';
import { afterCardStep } from '@/utils/assistant-guide.carrier';
import type { ChatMessage, GuideIntent } from '@/types/assistant.types';
import { useAssistantVoice } from '@/hooks/useAssistantVoice';
import { Composer } from './Composer';
import { ConversationList } from './ConversationList';
import { ShipmentChatList } from './ShipmentChatList';
import { ShipmentChatHeader, ShipmentChatMessages } from './ShipmentChatView';
import { useShipmentChats } from '@/hooks/useShipmentChats';
import { chatPlaceholder, chatTripId } from '@/utils/assistant-chats.utils';
import { GENERAL_KEY, assignGroupKeys, baseId, buildGroups } from '@/utils/assistant-groups.utils';
import { MessageBubble } from './MessageBubble';

const FOCUSABLE = 'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
/** Under this width the window fills the screen (Tailwind sm). */
const PHONE = '(max-width: 639px)';
const NEAR_BOTTOM = 80;
const VIEW_KEY = 'assistant.view';

const icon = {
  width: 17,
  height: 17,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Date-separator text: "Today", "Yesterday", else "dd MMM". */
const dayLabel = (d: Date) => {
  const now = new Date();
  if (sameDay(d, now)) return 'Today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return 'Yesterday';
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
};

const isPhone = () => typeof window !== 'undefined' && window.matchMedia(PHONE).matches;

/**
 * AI assistant for both desks: a round button bottom right that opens a floating chat window (400 px, full screen on a
 * phone). The page behind stays usable. Stays mounted while closed, so the open chat and a reply in progress are kept.
 */
export function AssistantPopup({ carrier = false }: { carrier?: boolean }) {
  const chat = useAssistantChat(carrier);
  const { user } = useAuth();
  // One chat for both workspaces: the workspace picks the steps, the user's roles pick the options.
  const env = useMemo(() => ({ carrier, user }), [carrier, user]);
  const guide = useAssistantGuide(chat, env);
  const menu = useMemo(() => (carrier ? carrierMenu(user) : GUIDE_MENU), [carrier, user]);
  // Timeline (every message in order) or By shipment (a chat list, one chat per shipment). The choice is remembered.
  const [mode, setModeState] = useState<'timeline' | 'shipment'>('timeline');
  const chats = useShipmentChats();
  /** The chat on screen in "By shipment"; null on the list and in the Timeline. */
  const chatKey = mode === 'shipment' ? chats.openKey : null;
  const attach = useAssistantAttachments(chatKey ?? 'timeline');
  const toast = useToast();
  const attachRef = useRef(attach);
  attachRef.current = attach;
  const files = useMemo(
    () => ({
      ids: () => attachRef.current.readyRefs.map((f) => f.id),
      clear: () => attachRef.current.clear(),
    }),
    [],
  );
  const talk = useAssistantTalk(chat, guide, { carrier, user, menu, files });
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [draft, setDraft] = useState('');
  const [focusKey, setFocusKey] = useState(0);
  // A refresh keeps the chat: it is put back before any greeting.
  const [unread, setUnread] = useState(0);
  const persist = useAssistantPersist({ chat, talk, userId: user?.id ?? null, carrier, open, setOpen, draft, setDraft, unread, setUnread, chats });
  // Each chat has its own unsent text; the Timeline has one of its own.
  const composerDraft = chatKey ? (chats.drafts[chatKey] ?? '') : draft;
  const setComposerDraft = (v: string) => (chatKey ? chats.setDraft(chatKey, v) : setDraft(v));
  // Assistant messages that arrive while the panel is closed are counted on the chat button; opening it clears them.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!persist.ready) return;
    if (!known.current) {
      known.current = new Set(chat.messages.map((m) => m.id));
      return;
    }
    let added = 0;
    for (const m of chat.messages) {
      if (known.current.has(m.id) || m.status === 'streaming') continue;
      known.current.add(m.id);
      if (m.role === 'assistant' && !m.greeting && !m.hidden && m.status === 'done' && !open) added += 1;
    }
    if (added) setUnread((n) => n + added);
  }, [persist.ready, chat.messages, open]);
  useEffect(() => {
    if (open) setUnread(0);
  }, [open]);
  const [groupQ, setGroupQ] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = () => {
    setSearchOpen(false);
    setGroupQ('');
  };
  const [seen, setSeen] = useState<Record<string, number>>({});
  const seenKey = `assistant.groupSeen.${user?.id ?? 'anon'}`;
  const seenBase = useRef(0);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(VIEW_KEY) === 'shipment') setModeState('shipment');
      const raw = JSON.parse(window.localStorage.getItem(seenKey) ?? 'null') as { base: number; at: Record<string, number> } | null;
      seenBase.current = raw?.base ?? Date.now();
      setSeen(raw?.at ?? {});
      if (!raw) window.localStorage.setItem(seenKey, JSON.stringify({ base: seenBase.current, at: {} }));
    } catch {
      seenBase.current = Date.now();
    }
  }, [seenKey]);
  const setMode = useCallback((m: 'timeline' | 'shipment') => {
    setModeState(m);
    try {
      window.localStorage.setItem(VIEW_KEY, m);
    } catch {
      /* storage blocked: the choice lasts until a refresh */
    }
  }, []);
  const markSeen = useCallback(
    (key: string) => {
      setSeen((s) => {
        const next = { ...s, [key]: Date.now() };
        try {
          window.localStorage.setItem(seenKey, JSON.stringify({ base: seenBase.current, at: next }));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [seenKey],
  );
  const groupKeys = useMemo(() => assignGroupKeys(chat.messages), [chat.messages]);
  const groups = useMemo(() => buildGroups(chat.messages, seen, groupKeys, seenBase.current), [chat.messages, seen, groupKeys]);
  const openChat = chats.openChat;
  const showInGroup = useCallback((key: string) => {
    setMode('shipment');
    setView('chat');
    setSearchOpen(false);
    setGroupQ('');
    openChat(key);
  }, [setMode, openChat]);
  const openGroup = chatKey ? (groups.find((g) => g.key === chatKey) ?? null) : null;
  // A chat whose messages are gone (or that is now known by another key) goes back to the list.
  const back = chats.back;
  useEffect(() => {
    if (chatKey && !openGroup && chat.messages.length > 0) back();
  }, [chatKey, openGroup, chat.messages.length, back]);

  // The open question belongs to the chat it was asked in: text typed in another chat is not its answer.
  const question = talk.snapshot() as { id: string; phase: string } | null;
  const questionMsg = question
    ? [...chat.messages].reverse().find((m) => m.talk?.id === question.id || (!!m.changeIntent && 'talk' in m.changeIntent && m.changeIntent.talk === question.id))
    : undefined;
  const owner = questionMsg ? groupKeys.get(questionMsg.id) : undefined;
  const elsewhere = !!chatKey && !!question && (question.phase === 'asking' || question.phase === 'review') && !!owner && owner !== chatKey;
  const openLast = openGroup?.messages[openGroup.messages.length - 1];
  /** Where typed text goes now: the open chat, or in the Timeline the chat the open question was asked in. */
  const here = useRef<{ chatKey: string | null; scope: string | null; elsewhere: boolean; last: ChatMessage | undefined }>({ chatKey: null, scope: null, elsewhere: false, last: undefined });
  const openTripId = chatKey ? chatTripId(chatKey, openGroup ?? undefined) : undefined;
  here.current = {
    chatKey,
    scope: chatKey ?? questionMsg?.chatKey ?? null,
    elsewhere,
    last: chatKey ? openLast && { ...openLast, tripId: openTripId ?? openLast.tripId } : chat.messages[chat.messages.length - 1],
  };
  /** The chat a tap on this message acts in. */
  const keyOf = (m: ChatMessage) => (mode === 'shipment' ? chats.openKey : (m.chatKey ?? null));
  // An open chat is read.
  useEffect(() => {
    if (open && view === 'chat' && openGroup && openGroup.unread > 0) markSeen(openGroup.key);
  }, [open, view, openGroup, markSeen]);
  const [newBelow, setNewBelow] = useState(false);
  const [voiceUsed, setVoiceUsed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const arrived = useRef<{ id?: string; status?: string; count: number }>({ count: 0 });
  const streamed = useRef<Set<string>>(new Set());
  const nearBottom = useRef(true);
  const lastTop = useRef(0);
  const readerMoved = useRef(0);
  const onReaderMove = () => {
    readerMoved.current = Date.now();
  };
  const wasOpen = useRef(false);
  const greeted = useRef<number>(-1);
  /** The Timeline: everything but what only the shipment chats keep. */
  const timeline = useMemo(() => chat.messages.filter((m) => !m.archived), [chat.messages]);
  const seenForms = useRef<Set<string>>(new Set());
  const last = chat.messages[chat.messages.length - 1];

  const close = useCallback(() => setOpen(false), []);
  /** A link was followed: on a phone the window covers the page, so it closes; on a desktop it floats and stays. */
  const navigated = useCallback(() => {
    if (isPhone()) setOpen(false);
  }, []);

  useEffect(() => {
    if (open) {
      setView('chat');
      setFocusKey((k) => k + 1);
      // The chat list has no composer: its first chat takes the focus.
      requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[data-testid="assistant-groups"] button')?.focus());
    } else if (wasOpen.current) fabRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const firstName = (user?.name ?? '').trim().split(/\s+/)[0];

  // A fresh chat starts with a greeting and the two things most people do.
  useEffect(() => {
    // Fresh: nothing here but what the shipment chats kept.
    if (!persist.ready || !open || chat.messages.some((m) => !m.archived) || greeted.current === chat.gen) return;
    greeted.current = chat.gen;
    chat.appendLocal([
      {
        id: localId('g'),
        role: 'assistant',
        content: `${greeting()}${firstName ? `, ${firstName}` : ''}! 👋 Welcome back. What can I help you with today?`,
        status: 'done',
        trips: [],
        at: new Date().toISOString(),
        greeting: true,
        guide: { options: menu },
      },
    ], { background: true });
  }, [persist.ready, open, chat, chat.messages, chat.gen, firstName, menu]);

  // A form a reply brought (a carrier action, or the AI asking for details) is asked one question at a time.
  useEffect(() => {
    if (last?.role !== 'assistant' || last.status !== 'done' || !last.form) return;
    if (seenForms.current.has(last.form.id)) return;
    seenForms.current.add(last.form.id);
    chat.setScope(last.chatKey ?? null);
    talk.startForm(last.form, last.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id, last?.status, last?.form?.id]);

  // A confirmed card ends its conversation: older choices stop being live.
  useEffect(() => {
    talk.settle(chat.messages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.messages]);

  // Scrolling: follow new messages only while the reader is near the bottom or has just answered; otherwise a small
  // "New messages" button. A reply that arrives whole and is taller than the view is shown from its start.
  const toBottom = useCallback(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
    setNewBelow(false);
  }, []);
  /** What is on screen: the open chat's messages, or all of them in the Timeline; the list has its own position. */
  const shownKey = mode === 'shipment' ? (chats.openKey ?? 'list') : 'timeline';
  const shownRef = useRef('timeline');
  const shown = openGroup ? openGroup.messages : timeline;
  const shownLast = shown[shown.length - 1];
  useEffect(() => {
    if (!open || view !== 'chat') return;
    const body = bodyRef.current;
    const switched = shownRef.current !== shownKey;
    shownRef.current = shownKey;
    const last = shownLast;
    const el = listRef.current?.lastElementChild as HTMLElement | null | undefined;
    if (switched) {
      // Another chat: it opens where it was left, else at its newest message. Nothing in it counts as just arrived.
      arrived.current = { id: last?.id, status: last?.status, count: shown.length };
      setNewBelow(false);
      if (!body) return;
      const saved = chats.scrolls.current.get(shownKey);
      body.scrollTop = saved ?? (shownKey === 'list' ? 0 : body.scrollHeight);
      nearBottom.current = saved === undefined;
      lastTop.current = body.scrollTop;
      return;
    }
    if (shownKey === 'list') return;
    if (last?.status === 'streaming' && last.content) streamed.current.add(last.id);
    const grew = shown.length > arrived.current.count;
    const justArrived = last?.role === 'assistant' && last.status === 'done' && (arrived.current.id !== last.id || arrived.current.status !== 'done');
    const answered = shown.slice(arrived.current.count).some((m) => m.role === 'user');
    arrived.current = { id: last?.id, status: last?.status, count: shown.length };
    if (!body) return;
    if (answered) nearBottom.current = true;
    if (!nearBottom.current) {
      if (grew || justArrived) setNewBelow(true);
      return;
    }
    if (justArrived && el && !streamed.current.has(last!.id) && el.offsetHeight > body.clientHeight - 24) {
      const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8;
      body.scrollTop = Math.max(0, top);
      nearBottom.current = false; // stay on the first line until the reader moves
      return;
    }
    toBottom();
  }, [open, view, shownKey, shown.length, shownLast?.content, shownLast?.status, shownLast?.guide, shownLast?.action?.status, chat.statusLine, toBottom]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const b = bodyRef.current;
    if (!b) return;
    // Only the reader scrolling up stops the follow, not content growing or shrinking under them.
    const atEnd = b.scrollHeight - b.scrollTop - b.clientHeight < NEAR_BOTTOM;
    if (atEnd) nearBottom.current = true;
    else if (b.scrollTop < lastTop.current && Date.now() - readerMoved.current < 1000) nearBottom.current = false;
    lastTop.current = b.scrollTop;
    if (nearBottom.current) setNewBelow(false);
    // Each chat (and the list) keeps its own place.
    if (view === 'chat' && mode === 'shipment' && shownRef.current === shownKey) {
      if (atEnd && shownKey !== 'list') chats.scrolls.current.delete(shownKey);
      else chats.scrolls.current.set(shownKey, b.scrollTop);
    }
  };

  // Keep the typed text when a send fails, so it can be edited and resent.
  useEffect(() => {
    if (!chat.failedText) return;
    const key = chat.messages[chat.messages.length - 2]?.chatKey;
    if (key && mode === 'shipment') {
      if (!(chats.drafts[key] ?? '').trim()) chats.setDraft(key, chat.failedText);
    } else setDraft((d) => (d.trim() === '' ? chat.failedText! : d));
  }, [chat.failedText]); // eslint-disable-line react-hooks/exhaustive-deps

  // Document level: the composer is disabled while a reply streams, so focus can drop to the body.
  useEffect(() => {
    if (!open) return;
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // In one chat, Escape goes back to the list; from there it closes.
      if (here.current.chatKey && view === 'chat') back();
      else close();
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, [open, close, view, back]);

  const busy = chat.streaming || guide.busy;

  // Carrier: a new load offer shows up as a message once the chat is quiet: nothing typing, loading or waiting for
  // Confirm, and (with the panel open) no new message for 1.5 seconds.
  const quietNow = () => {
    const lastAt = chat.messages.length ? +new Date(chat.messages[chat.messages.length - 1].at ?? 0) : 0;
    return persist.ready && !busy && composerDraft.trim() === '' && !talk.snapshot() && !chat.messages.some((m) => m.action?.status === 'PENDING') && (!open || Date.now() - lastAt > 1500);
  };
  const greetMsg = (): ChatMessage => ({ id: localId('g'), role: 'assistant', content: `${greeting()}${firstName ? `, ${firstName}` : ''}! 👋 Welcome back. What can I help you with today?`, status: 'done', trips: [], at: new Date().toISOString(), greeting: true, guide: { options: menu } });
  useAssistantOffers(chat, quietNow, !!user, greetMsg);
  // Changes made on a page, in another tab or by the other side keep the chat's cards and next steps current.
  useAssistantSync(chat, user, open, persist.ready, quietNow);

  /** Typed or spoken text: first as an answer to the open question, then as a menu action or search, else the AI. */
  const route = useCallback(
    async (text: string, source?: 'voice', where?: string | null): Promise<'sent' | 'done'> => {
      const t = text.trim();
      const h = here.current;
      const scope = where !== undefined ? where : h.scope;
      chat.setScope(scope);
      // When the AI cannot answer (switched off, down, timed out), the reply says why and offers the next steps:
      // back to the open booking, the actions the text was about, and the menu. The chat never dead-ends.
      const toAi = async (message: string) => {
        const r = await chat.send(message, [], source);
        if (!r.error || !r.replyId) return;
        const block = talk.recoverBlock(t);
        // "Continue booking" is offered only in the chat the booking is open in.
        chat.patchMessage(r.replyId, { guide: h.elsewhere ? { ...block, chips: block.chips?.filter((c) => c.intent?.kind !== 'resume') } : block });
      };
      // A question is waiting in another chat: it keeps waiting, and these words go to the assistant here.
      if (h.elsewhere) {
        await toAi(t);
        return 'sent';
      }
      const said = await talk.say(t, source);
      if (said === 'handled') return 'done';
      if (said === 'ai') {
        const taps = source === 'voice' ? talk.answersText() : '';
        await toAi(taps ? `${taps}\nSpoken: ${t}` : t);
        return 'sent';
      }
      // In a shipment's chat "it" and "this" mean that shipment, which the assistant is told.
      if (h.chatKey && h.chatKey !== GENERAL_KEY && /\b(it|this)\b/i.test(t) && !/\b(lr|pod|invoice|documents?|book)\b/i.test(t)) {
        await toAi(t);
        return 'sent';
      }
      const f = talk.free(t, h.last, source);
      if (f === 'handled') return 'done';
      if (f === 'ai') {
        await toAi(t);
        return 'sent';
      }
      if (f.run.kind === 'book') void talk.startBooking(f.run, f.said);
      else void guide.run(f.run, f.said, source);
      return 'done';
    },
    [talk, chat, guide],
  );

  const pick = useCallback(
    (intent: GuideIntent, said: string, key?: string | null) => {
      setView('chat');
      // From the chat list (Main menu) the answer goes to General, which opens.
      const listed = mode === 'shipment' && !here.current.chatKey;
      if (listed) openChat(GENERAL_KEY);
      const where = listed ? GENERAL_KEY : (key !== undefined ? key : here.current.scope);
      chat.setScope(where);
      switch (intent.kind) {
        case 'expand':
          return void chat.patchMessage(intent.msg, { content: intent.content, guide: intent.guide });
        case 'book':
          return void talk.startBooking(intent, said);
        case 'say':
          return void route(intent.text, undefined, where);
        case 'other':
          setFocusKey((k) => k + 1);
          return void guide.run(intent, said);
        case 'answer':
        case 'skip':
        case 'again':
        case 'recover':
        case 'stop':
        case 'resume':
        case 'act':
          return void talk.run(intent, said);
        default:
          return void guide.run(intent, said);
      }
    },
    [guide, talk, route, chat, mode, openChat],
  );

  const sending = useRef(false);
  const submitNow = useCallback(
    async (t: string) => {
      const refs = attach.readyRefs.map(({ id, name, size, mimeType }) => ({ id, name, size, mimeType }));
      setView('chat');
      setComposerDraft('');
      chat.setScope(here.current.scope);
      // A POD question keeps the files waiting in the composer and takes the text as its answer.
      if (refs.length > 0 && talk.keepsFiles() && !here.current.elsewhere) {
        await talk.say(t);
        return;
      }
      attach.clear();
      if (refs.length > 0) {
        await chat.send(t, refs);
        return;
      }
      await route(t);
    },
    [chat, attach, talk, route], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const submit = useCallback(
    async (text: string) => {
      const t = text.trim();
      // One send at a time: a second Enter or click before the first is under way does nothing.
      if (!t || sending.current || chat.streaming || guide.busy || attach.uploading || attach.hasFailed) return;
      sending.current = true;
      try {
        await submitNow(t);
      } finally {
        sending.current = false;
      }
    },
    [chat, guide, attach, submitNow],
  );

  // Spoken text goes through the same path as typed text, marked as voice.
  const [voiceQueue, setVoiceQueue] = useState<{ text: string; scope: string | null }[]>([]);
  const sendVoiceNow = useCallback(
    async (text: string, scope: string | null) => {
      setView('chat');
      await route(text, 'voice', scope);
    },
    [route],
  );
  // Never drop spoken text: while a reply is streaming it waits, then goes out in the chat it was spoken in.
  const voice = useAssistantVoice((t) => {
    setVoiceUsed(true);
    const scope = here.current.scope;
    if (chat.streaming || guide.busy) setVoiceQueue((q) => [...q, { text: t, scope }]);
    else void sendVoiceNow(t, scope);
  });
  useEffect(() => {
    if (chat.streaming || guide.busy || voiceQueue.length === 0) return;
    const { scope } = voiceQueue[0]!;
    const t = voiceQueue.filter((v) => v.scope === scope).map((v) => v.text).join(' ');
    setVoiceQueue((q) => q.filter((v) => v.scope !== scope));
    void sendVoiceNow(t, scope);
  }, [chat.streaming, guide.busy, voiceQueue, sendVoiceNow]);
  const { cancel: cancelVoice } = voice;
  // Recording stops when the panel closes or another chat is opened.
  useEffect(() => {
    cancelVoice();
  }, [open, chats.openKey, cancelVoice]);
  useEffect(() => {
    if (voice.phase !== 'idle') setVoiceUsed(true);
  }, [voice.phase]);

  const retry = () => {
    setDraft('');
    chat.retry();
  };

  /** General and the Timeline start over; every shipment chat stays as it is, with its draft, question and card. */
  const freshGeneral = () => {
    // A question asked in a shipment's chat keeps waiting there.
    if (!owner || owner === GENERAL_KEY) talk.reset();
    attach.clearScopes(['timeline', GENERAL_KEY]);
    setDraft('');
    setVoiceQueue((q) => q.filter((v) => !!v.scope && v.scope !== GENERAL_KEY));
    if (mode === 'shipment') chats.freshGeneral();
    else chats.setDraft(GENERAL_KEY, '');
    setView('chat');
    nearBottom.current = true;
  };
  const startNew = () => {
    chat.newChat(true);
    freshGeneral();
    setFocusKey((k) => k + 1);
  };

  const openConversation = async (id: string) => {
    // The last open wins; a chat that was replaced while it loaded reports null and changes nothing.
    // Cards and links come back with the messages; the last message also gets Main menu so there is a way on.
    const done = await chat.openConversation(id, (loaded: ChatMessage[]) =>
      loaded.map((m, i) => (i === loaded.length - 1 && m.role === 'assistant' && !m.guide ? { ...m, guide: { nav: [MENU_NAV] } } : m)),
    );
    if (done === null) return;
    if (done) {
      freshGeneral();
      setFocusKey((k) => k + 1);
    } else toast({ tone: 'error', title: 'I could not open that chat. Please try again.' });
  };

  /** More options: the rest of a message's choices, as one list in a new message. No user bubble; the question stays open. */
  const more = useCallback(
    (m: ChatMessage) => {
      const g = m.guide;
      if (!g) return;
      const rest = mergeChips(g).slice(g.visible ?? VISIBLE_CHOICES);
      if (!rest.length && !g.multi) return;
      chat.patchMessage(m.id, { expanded: true });
      chat.setScope(keyOf(m));
      chat.appendLocal([
        {
          id: localId('l'),
          role: 'assistant',
          content: g.multi ? 'Tick the ones you want, then press Done.' : m.talk ? 'Here are the other options.' : 'Here are some more things I can help with.',
          status: 'done',
          trips: [],
          at: new Date().toISOString(),
          guide: g.multi ? { multi: g.multi } : { list: rest, ...(g.search ? { search: g.search } : {}) }, // an open search stays open
        },
      ]);
    },
    [chat, mode, chats.openKey], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** What follows a confirmed card (next step on a held shipment, or the driver not being on the app). */
  const followCard = useCallback(
    async (kind: string, result?: { tripId?: string; tripNumber?: string; swapped?: boolean } | null, where?: string) => {
      if (!carrier || !result?.tripId) return;
      const mine = chat.genRef.current;
      const r = await afterCardStep(kind, result, user).catch(() => null);
      // After New chat only a shipment chat still wants it.
      if (r && (chat.genRef.current === mine || (!!where && where !== GENERAL_KEY)))
        chat.appendLocal([{ id: localId('g'), role: 'assistant', content: r.content, status: 'done', trips: [], at: new Date().toISOString(), tripId: result.tripId, guide: r.guide, ...(where ? { chatKey: where } : {}) }], { background: true });
    },
    [carrier, chat, user],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // On a phone the window is the whole screen, so Tab stays inside it. On a desktop the page behind stays usable.
    if (e.key !== 'Tab' || !isPhone()) return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (items.length === 0) return;
    const first = items[0]!;
    const lastEl = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      first.focus();
    }
  };

  const lastIdx = chat.messages.length - 1;
  const live = talk.live;
  const selected = talk.selected;
  /** The index of the user's last message in this chat. */
  const lastUserIn = (key: string) => chat.messages.reduce((n, x, k) => (x.role === 'user' && (groupKeys.get(x.id) ?? GENERAL_KEY) === key ? k : n), -1);
  // Once the user has answered and the chat moved on, the earlier messages' choices are history: ticked if chosen,
  // greyed and not tappable otherwise. Update messages (keepLive) stay live per choice until it is used.
  const lastUser = chat.messages.reduce((n, x, k) => (x.role === 'user' ? k : n), -1);

  const indexOf = useMemo(() => new Map(chat.messages.map((m, i) => [m.id, i])), [chat.messages]);
  /** One message as the chat shows it. In the timeline it also carries day separators and a link to its shipment's group. */
  const renderBubble = (m: ChatMessage, i: number, inTimeline: boolean, groupPrev?: ChatMessage) => {
    const prev = inTimeline ? chat.messages.slice(0, i).reverse().find((x) => !x.hidden && !x.archived) : groupPrev;
    const isLast = i === lastIdx;
    const chatLast = openGroup ? m.id === openLast?.id : isLast;
    // A message of one chat is only moved past by what the user says in that chat.
    const own = mode === 'shipment' ? (groupKeys.get(m.id) ?? GENERAL_KEY) : m.chatKey;
    const movedOn = i < (own ? lastUserIn(own) : lastUser);
    // Everything in a message the chat has moved past is off. Update messages stay live until used: a single one locks once
    // acted on; a group locks item by item (its chosen chips).
    const locked = (movedOn && !m.keepLive) || (m.keepLive === true && !!m.chosen?.length);
    const day = m.at ? new Date(m.at) : null;
    const prevDay = prev?.at ? new Date(prev.at) : null;
    const newDay = inTimeline && !!day && !m.hidden && (!prevDay || !sameDay(day, prevDay));
    const gKey = groupKeys.get(m.id);
    const gMeta = inTimeline && gKey && gKey !== GENERAL_KEY ? groups.find((g) => g.key === gKey)?.meta : undefined;
    return (
      <Fragment key={m.id}>
        {newDay && (
          <li role="separator" aria-label={dayLabel(day!)} className="my-2 flex justify-center">
            <span className={`${TEXT.small} font-medium text-ink-muted`}>{dayLabel(day!)}</span>
          </li>
        )}
        <MessageBubble
          message={m}
          grouped={!!prev && prev.role === m.role}
          statusLine={chat.statusLine}
          carrier={carrier}
          canRetry={!chat.streaming && isLast}
          onRetry={retry}
          onNavigate={navigated}
          onActionPatch={(id, patch) => {
            chat.patchAction(id, patch);
            if (patch.status === 'CONFIRMED' && m.action?.id === id) void followCard(m.action.kind, patch.result, keyOf(m) ?? undefined);
          }}
          onActionRefresh={(id) => chat.refreshActions(id)}
          onActionSwitch={talk.switchMode}
          suggestions={chatLast && !busy ? m.suggestions : undefined}
          continueChip={chatLast && !busy && !elsewhere && m.role === 'assistant' && !m.talk && !m.guide && !m.action ? talk.continueChip() : null}
          onGuidePick={(intent, said) => {
            if (intent.kind !== 'expand' && m.guide) chat.patchMessage(m.id, { chosen: [...(m.chosen ?? []), said] });
            pick(intent, said, keyOf(m));
          }}
          onMore={more}
          guideDisabled={busy}
          locked={locked}
          isSelected={(msg, chip) => !!msg.chosen?.includes(chip.label) || selected(msg, chip)}
          isLive={(intent) => !locked && live(intent)}
          onGuideRetry={(id, intent) => {
            chat.setScope(keyOf(m));
            guide.retry(id, intent);
          }}
          editorFor={talk.editorFor}
        />
        {gMeta && m.role === 'assistant' && m.status === 'done' && (
          <li className="mb-1 ml-[30px]">
            <button
              type="button"
              onClick={() => showInGroup(gKey!)}
              data-testid="assistant-show-in-group"
              className={`inline-flex min-h-[28px] items-center rounded-md px-1 ${TEXT.small} font-semibold text-brand-dark underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[44px]`}
            >
              Show {gMeta.number ?? 'shipment'} in group
            </button>
          </li>
        )}
      </Fragment>
    );
  };

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="assistant-popup"
        aria-label={unread ? `Open AI assistant, ${unread} unread ${unread === 1 ? 'message' : 'messages'}` : 'Open AI assistant'}
        data-testid="assistant-open"
        className={`fixed bottom-[calc(70px+env(safe-area-inset-bottom))] right-3 z-40 h-11 w-11 items-center justify-center rounded-full bg-brand text-white shadow-float transition-colors hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:bottom-4 md:right-4 ${open ? 'hidden' : 'flex'}`}
      >
        <Sparkle size={20} className="text-white" />
        {unread > 0 && (
          <>
            <span aria-hidden="true" className="absolute inset-0 -z-10 rounded-full bg-brand/40 motion-safe:animate-ping" />
            <span
              data-testid="assistant-unread"
              className="absolute -right-1 -top-1 min-w-[22px] rounded-full border-2 border-white bg-tone-danger px-1 text-center text-[12px] font-bold leading-[18px] text-white"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          </>
        )}
        {chat.streaming && <span className="absolute right-0.5 top-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-attention" />}
      </button>

      <div
        id="assistant-popup"
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="assistant-title"
        data-testid="assistant-panel"
        onKeyDown={onKeyDown}
        className={
          open
            ? 'assistant-font fixed inset-0 z-50 flex flex-col overflow-clip bg-canvas sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(720px,calc(100dvh-2rem))] sm:w-[360px] lg:w-[372px] sm:rounded-2xl sm:border sm:border-line sm:shadow-float'
            : 'hidden'
        }
      >
        {/* Header */}
        <div data-testid="assistant-header" className="flex h-12 shrink-0 items-center gap-1.5 border-b border-brand-dark bg-brand-dark px-2 text-white">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15">
            <Sparkle size={16} className="text-white" />
          </span>
          <div className="mr-auto min-w-0">
            <h2 id="assistant-title" data-testid="assistant-title" className={`truncate font-sans ${TEXT.title}`}>
              AI assistant
            </h2>
            <p className={`flex min-w-0 items-center gap-1.5 ${TEXT.meta} text-white/85`}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${chat.streaming ? 'animate-pulse bg-amber-300' : 'bg-emerald-300'}`} aria-hidden="true" />
              <span data-testid="assistant-presence" className="truncate">{chat.streaming ? 'typing…' : 'Online · asks before it changes anything'}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {chat.messages.length > 0 && (
              <button type="button" onClick={() => pick({ kind: 'menu' }, 'Main menu')} disabled={busy} className={HEAD_BTN_CLASS} data-testid="assistant-menu" title="Main menu" aria-label="Main menu">
                <svg {...icon}>
                  <path d="M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z" />
                </svg>
              </button>
            )}
            <button type="button" onClick={startNew} className={HEAD_BTN_CLASS} data-testid="assistant-new-chat" title="New chat" aria-label="New chat">
              <svg {...icon}>
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setView((v) => (v === 'history' ? 'chat' : 'history'))}
              aria-pressed={view === 'history'}
              className={`${HEAD_BTN_CLASS} ${view === 'history' ? 'bg-white/25' : ''}`}
              data-testid="assistant-history-toggle"
              title="Past chats"
              aria-label="Past chats"
            >
              <svg {...icon}>
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />
              </svg>
            </button>
            <button type="button" onClick={close} aria-label="Close assistant" title="Close" data-testid="assistant-close" className={HEAD_BTN_CLASS}>
              <svg {...icon}>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>

        {view === 'chat' && openGroup && (
          <ShipmentChatHeader group={openGroup} onBack={back} onDocs={(r) => pick({ kind: 'docs', ...(r.id ? { id: r.id } : { q: r.number }) }, `Documents${r.number ? ` for ${r.number}` : ''}`)} />
        )}
        {view === 'chat' && !openGroup && chat.messages.length > 0 && (
          <div className="flex h-10 shrink-0 items-center justify-center gap-2 border-b border-line bg-white px-2.5">
            {mode === 'shipment' && searchOpen ? (
              <div className="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-full border border-brand bg-white pl-2.5 pr-1 focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-brand">
                <label className="sr-only" htmlFor="assistant-group-search">Search shipments by number, city or carrier</label>
                <input
                  id="assistant-group-search"
                  type="search"
                  autoFocus
                  value={groupQ}
                  onChange={(e) => setGroupQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), closeSearch())}
                  placeholder="Search shipment, city, carrier"
                  data-testid="assistant-group-search"
                  className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-muted [&::-webkit-search-cancel-button]:hidden"
                />
                <button type="button" onClick={closeSearch} aria-label="Close search" data-testid="assistant-group-search-close" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            ) : (
              <>
            <div role="group" aria-label="Chat view" data-testid="assistant-view-toggle" className="inline-flex rounded-full bg-brand-tint p-0.5">
              {(['timeline', 'shipment'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={mode === v}
                  onClick={() => setMode(v)}
                  data-testid={`assistant-view-${v}`}
                  className={`inline-flex h-6 items-center rounded-full px-3 text-[11.5px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-8 ${mode === v ? 'bg-brand text-white shadow-sm' : 'text-brand-dark'}`}
                >
                  {v === 'timeline' ? 'Timeline' : 'By shipment'}
                </button>
              ))}
            </div>
            {mode === 'shipment' && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label={groupQ ? `Search shipments (filtered by "${groupQ}")` : 'Search shipments'}
                data-testid="assistant-group-search-open"
                className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-tint text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
              </button>
            )}
              </>
            )}
          </div>
        )}

        {/* Body */}
        <div className="relative min-h-0 flex-1">
          <div ref={bodyRef} onScroll={onScroll} onWheel={onReaderMove} onTouchMove={onReaderMove} onPointerMove={(e) => e.buttons && onReaderMove()} onPointerDown={(e) => e.target === e.currentTarget && onReaderMove()} onKeyDown={(e) => ['ArrowUp', 'PageUp', 'Home'].includes(e.key) && onReaderMove()} data-testid="assistant-body" className="assistant-chat-bg relative h-full overflow-y-auto overflow-x-hidden px-3 py-3 [scrollbar-color:#CBD5D1_transparent] [scrollbar-width:thin]">
            {view === 'history' ? (
              <div className="w-full rounded-xl border border-line bg-white">
                <p className={`border-b border-line px-3 py-2 ${TEXT.subheading}`}>Past chats</p>
                <ConversationList conversations={chat.history} failed={chat.historyError} activeId={chat.conversationId} onLoad={chat.loadHistory} onOpen={openConversation} />
              </div>
            ) : mode === 'shipment' ? (
              openGroup ? (
                <ShipmentChatMessages group={openGroup} listRef={listRef} renderMessage={(m, prev) => renderBubble(m, indexOf.get(baseId(m.id)) ?? 0, false, prev)} />
              ) : (
                <ShipmentChatList groups={groups} q={groupQ} onOpen={openChat} leftKey={chats.leftKey} />
              )
            ) : (
              <>
                <ul ref={listRef} aria-live="polite" aria-label="Conversation" data-testid="assistant-messages" className="flex flex-col">
                  {timeline.map((m) => renderBubble(m, indexOf.get(m.id) ?? 0, true))}
                </ul>
                <div ref={endRef} />
              </>
            )}
          </div>
          {newBelow && view === 'chat' && (
            <button
              type="button"
              onClick={toBottom}
              data-testid="assistant-new-messages"
              className="absolute bottom-1.5 right-3 rounded-full bg-ink/85 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[40px]"
            >
              New messages ↓
            </button>
          )}
        </div>

        {/* Composer */}
        {view === 'chat' && (mode !== 'shipment' || openGroup) && (
          <div className="shrink-0 border-t border-line bg-white px-2.5 py-2">
            {voiceQueue.length > 0 && (
              <p role="status" data-testid="assistant-voice-queued" className={`mb-1.5 truncate rounded-lg bg-brand-tint px-3 py-1 ${TEXT.small} text-brand-dark`}>
                Heard “{voiceQueue.map((v) => v.text).join(' ')}”. Sending when the reply is ready.
              </p>
            )}
            <Composer
              key={chatKey ?? 'timeline'}
              placeholder={openGroup ? ((!elsewhere && talk.placeholder()) || chatPlaceholder(openGroup)) : talk.placeholder()}
              secondary
              value={composerDraft}
              onChange={setComposerDraft}
              streaming={chat.streaming}
              busy={guide.busy}
              onSend={() => void submit(composerDraft)}
              onStop={chat.stop}
              focusKey={focusKey}
              attachments={attach.items}
              attachProblems={attach.problems}
              onAttach={attach.add}
              onRemoveAttachment={attach.remove}
              voice={voice}
              showMic
            />
            {voice.enabled && voice.mode === 'browser' && voiceUsed && (
              <p className={`mt-1 ${TEXT.meta} text-ink-muted`} data-testid="assistant-voice-privacy">
                Your browser&apos;s speech service converts your voice to text.
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
