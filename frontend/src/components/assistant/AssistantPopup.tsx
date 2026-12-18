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
import { useAssistantGuide, userMsg } from '@/hooks/useAssistantGuide';
import { useAssistantUnderstand } from '@/hooks/useAssistantUnderstand';
import { useAssistantTalk } from '@/hooks/useAssistantTalk';
import { useAuth } from '@/lib/auth';
import type { AssistantAction, ChatMessage, GuideIntent, GuideOption, GuideRecord, UnderstandResponse } from '@/types/assistant.types';
import { useAssistantVoice } from '@/hooks/useAssistantVoice';
import { Composer } from './Composer';
import { ConversationList } from './ConversationList';
import { MessageBubble } from './MessageBubble';

const FOCUSABLE = 'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
/** Under this width the window fills the screen (Tailwind sm). */
const PHONE = '(max-width: 639px)';
const NEAR_BOTTOM = 80;

const icon = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** "Today", "Yesterday" or the date, in India time, for the small divider above each day's first message. */
const dayKey = (at?: string) => {
  if (!at) return '';
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};
const dayName = (key: string) => {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 864e5).toISOString());
  if (key === today) return 'Today';
  if (key === yesterday) return 'Yesterday';
  return new Date(`${key}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
};

/** The reply to typed text the chat could not match to anything it can do (and no AI to ask). */
const notUnderstood = (text: string, carrier: boolean) => {
  const said = text.length > 40 ? `${text.slice(0, 40).trim()}…` : text;
  const examples = carrier ? '"available shipments", "assign a truck" or "submit POD"' : '"book a shipment", "track SH-24150" or "show exceptions"';
  return `Sorry, I didn't understand "${said}".\nPick one of the options below, or try something like ${examples}.`;
};

/** Flows whose own text does not repeat the server's reply, so the reply is shown above them. */
const ANSWERED_FLOWS = new Set(['shipment', 'cAssign', 'cForm']);

/** A plain yes or no typed right after a waiting card presses that card's own Confirm or Cancel. */
const YES_RE = /^(yes|yeah|yep|yup|y|ok|okay|sure|confirm|confirmed|confirm it|go ahead|do it|proceed|please do|yes please|yes confirm|yes go ahead|alright)$/;
const NO_RE = /^(no|nope|n|cancel|cancel it|never mind|nevermind|not now|no thanks|don'?t|do not)$/;
const plain = (t: string) => t.toLowerCase().replace(/[.!,]+/g, '').replace(/\s+/g, ' ').trim();

/** SH-0142 form of a shipment number found in a card title. */
const shipmentNumberIn = (title?: string) => {
  const hit = title ? /\bSH-?(\d+)\b/i.exec(title) : null;
  return hit ? `SH-${hit[1]}` : undefined;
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
  const attach = useAssistantAttachments();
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
  const understand = useAssistantUnderstand();
  // Understanding belongs to one conversation (like guide busy): New chat ends it at once and a late answer is dropped.
  const [thinkEpoch, setThinkEpoch] = useState<number | null>(null);
  const thinking = thinkEpoch === chat.epoch;
  // Set when a spoken transcript is put in the message box; the next send is then marked as voice.
  const voicePending = useRef(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [draft, setDraft] = useState('');
  const [focusKey, setFocusKey] = useState(0);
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
  const wasOpen = useRef(false);
  const greeted = useRef<number>(-1);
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
    } else if (wasOpen.current) fabRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const firstName = (user?.name ?? '').trim().split(/\s+/)[0];

  // A fresh chat starts with a greeting and the two things most people do.
  useEffect(() => {
    if (!open || chat.messages.length > 0 || greeted.current === chat.epoch) return;
    greeted.current = chat.epoch;
    chat.appendLocal([
      {
        id: localId('g'),
        role: 'assistant',
        content: `Hi${firstName ? ` ${firstName}` : ''}! Welcome back. What can I help you with today?`,
        status: 'done',
        trips: [],
        at: new Date().toISOString(),
        greeting: true,
        guide: { options: menu },
      },
    ]);
  }, [open, chat, chat.messages.length, chat.epoch, firstName, menu]);

  // A form a reply brought (a carrier action, or the AI asking for details) is asked one question at a time.
  useEffect(() => {
    if (last?.role !== 'assistant' || last.status !== 'done' || !last.form) return;
    if (seenForms.current.has(last.form.id)) return;
    seenForms.current.add(last.form.id);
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
  useEffect(() => {
    if (!open) return;
    const body = bodyRef.current;
    const el = listRef.current?.lastElementChild as HTMLElement | null | undefined;
    if (last?.status === 'streaming' && last.content) streamed.current.add(last.id);
    const grew = chat.messages.length > arrived.current.count;
    const justArrived = last?.role === 'assistant' && last.status === 'done' && (arrived.current.id !== last.id || arrived.current.status !== 'done');
    arrived.current = { id: last?.id, status: last?.status, count: chat.messages.length };
    if (!body) return;
    const own = last?.role === 'user';
    if (!own && !nearBottom.current) {
      if (grew || justArrived) setNewBelow(true);
      return;
    }
    if (justArrived && el && !streamed.current.has(last!.id) && el.offsetHeight > body.clientHeight - 24) {
      const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8;
      body.scrollTop = Math.max(0, top);
      return;
    }
    toBottom();
  }, [open, chat.messages.length, last?.content, last?.status, last?.guide, chat.statusLine, toBottom]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const b = bodyRef.current;
    if (!b) return;
    nearBottom.current = b.scrollHeight - b.scrollTop - b.clientHeight < NEAR_BOTTOM;
    if (nearBottom.current) setNewBelow(false);
  };

  // Keep the typed text when a send fails, so it can be edited and resent.
  useEffect(() => {
    if (chat.failedText) setDraft((d) => (d.trim() === '' ? chat.failedText! : d));
  }, [chat.failedText]);

  // Document level: the composer is disabled while a reply streams, so focus can drop to the body.
  useEffect(() => {
    if (!open) return;
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, [open, close]);

  const busy = chat.streaming || guide.busy || thinking;

  /** The shipment the user is looking at: the newest shipment or load card (or single record) in the chat. */
  const focusNumber = useCallback((): string | undefined => {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      const m = chat.messages[i]!;
      if (m.role !== 'assistant') continue;
      const n = m.focus ?? shipmentNumberIn(m.guide?.detail?.title);
      if (n) return n;
    }
    return undefined;
  }, [chat.messages]);

  /** The server's reply as the message's click-first block: records, at most two options, a link, then the menu (More options). */
  const understoodBlock = useCallback(
    (r: UnderstandResponse, bookingOpen: boolean) => {
      if (bookingOpen) {
        const back = talk.continueChip();
        return { chips: back ? [back] : [] };
      }
      const records: GuideRecord[] = (r.records ?? []).map((x) => ({
        id: x.id,
        title: x.number,
        subtitle: x.title,
        meta: [x.subtitle, x.meta].filter(Boolean).join(' · ') || undefined,
        badge: x.badge,
        intent: { kind: carrier ? 'cLoad' : 'shipment', id: x.id },
      }));
      const options: GuideOption[] = r.options.slice(0, 2).map((o) => ({
        label: o.label,
        intent: o.run ? (o.run as GuideIntent) : { kind: 'say', text: o.say ?? o.label },
      }));
      const rest: GuideOption[] = r.next === 'confirm' ? [] : menu.filter((m) => !options.some((o) => o.label === m.label));
      return {
        records: records.length ? records : undefined,
        options: [...options, ...rest],
        links: r.href ? [{ label: 'Open page', href: r.href, primary: true }] : undefined,
      };
    },
    [carrier, menu, talk],
  );

  /**
   * One typed turn through the natural-language endpoint. The user's bubble and a typing bubble show at once.
   * 'done': handled here. 'chat': the AI should answer. 'failed': the endpoint is unavailable; use the old rules.
   * The bubbles of 'chat' and 'failed' are removed first: the path that follows adds the user's bubble itself.
   */
  const understandTurn = useCallback(
    async (t: string, source: 'voice' | undefined, bookingOpen: boolean): Promise<'done' | 'chat' | 'failed'> => {
      const mine = chat.epochRef.current;
      const bubble = userMsg(t, source ? { source } : {});
      const typing: ChatMessage = { id: localId('g'), role: 'assistant', content: '', status: 'streaming', trips: [], pendingLabel: 'Thinking…', at: new Date().toISOString() };
      chat.appendLocal([bubble, typing]);
      setThinkEpoch(mine);
      const r = await understand({ message: t, ...(chat.conversationId ? { conversationId: chat.conversationId } : {}), ...(source ? { source } : {}), ...(focusNumber() ? { focus: focusNumber() } : {}) });
      setThinkEpoch((e) => (e === mine ? null : e));
      if (chat.epochRef.current !== mine) return 'done'; // New chat or another chat was opened meanwhile
      if (!r) {
        chat.removeLocal([bubble.id, typing.id]);
        return 'failed';
      }
      chat.adoptConversation(r.conversationId);
      if (r.next === 'chat' || (bookingOpen && r.next !== 'answer')) {
        chat.removeLocal([bubble.id, typing.id]);
        return 'chat';
      }
      if (r.run && !bookingOpen && r.next !== 'answer') {
        // Same path as a tapped option, but the user's bubble is already shown. The server's reply stays above a flow
        // that does not say the same thing itself: the answer about one shipment, who is free, a name it can't find.
        if (r.reply && ANSWERED_FLOWS.has(r.run.kind)) chat.patchMessage(typing.id, { status: 'done', pendingLabel: undefined, content: r.reply });
        else chat.removeLocal([typing.id]);
        setView('chat');
        if (r.run.kind === 'book') void talk.startBooking(r.run as Extract<GuideIntent, { kind: 'book' }>, t, true);
        else void guide.run(r.run as GuideIntent, t, source, true);
        return 'done';
      }
      const one = r.records?.length === 1 ? r.records[0]!.number : undefined;
      chat.patchMessage(typing.id, {
        status: 'done',
        pendingLabel: undefined,
        content: r.reply,
        guide: understoodBlock(r, bookingOpen),
        ...(r.action && !bookingOpen ? { action: r.action as AssistantAction } : {}),
        ...(one ? { focus: one } : {}),
      });
      return 'done';
    },
    [chat, understand, focusNumber, understoodBlock, talk, guide],
  );

  /** A typed yes (or no) right after a waiting card: the card's own Confirm (or Cancel) is pressed, so the same checks run. */
  const decideTyped = useCallback(
    (t: string, source?: 'voice'): boolean => {
      const m = [...chat.messages].reverse().find((x) => !x.hidden);
      if (!m || m.role !== 'assistant' || m.action?.status !== 'PENDING') return false;
      const c = plain(t);
      const verb = YES_RE.test(c) ? 'confirm' : NO_RE.test(c) ? 'cancel' : null;
      if (!verb) return false;
      const li = listRef.current?.lastElementChild as HTMLElement | null | undefined;
      const button = li?.querySelector<HTMLButtonElement>(`[data-testid="assistant-action-${verb}"]`);
      if (!button || button.disabled) return false;
      chat.appendLocal([userMsg(t, source ? { source } : {})]);
      button.click();
      return true;
    },
    [chat],
  );

  /** Typed or spoken text: the open question first, then instant local answers, then the understanding endpoint, then the AI. */
  const route = useCallback(
    async (text: string, source?: 'voice'): Promise<'sent' | 'done'> => {
      const t = text.trim();
      // When the AI cannot answer (switched off, down, timed out), the reply says why and offers the next steps:
      // back to the open booking, the actions the text was about, and the menu. The chat never dead-ends.
      const toAi = async (message: string) => {
        const r = await chat.send(message, [], source);
        if (!r.error || !r.replyId) return;
        // Without the AI the chat only knows its own actions: say plainly that the text wasn't understood and suggest
        // what to do instead (the open booking first, then the actions the text is about). Other errors keep their
        // message and Try again.
        if (r.error.code === 'ASSISTANT_NOT_CONFIGURED')
          chat.patchMessage(r.replyId, { status: 'done', error: undefined, content: notUnderstood(t, carrier), guide: talk.recoverBlock(t) });
        else chat.patchMessage(r.replyId, { guide: talk.recoverBlock(t) });
      };
      const said = await talk.say(t, source);
      if (said === 'handled') return 'done';
      if (said === 'ai') {
        // A question while the booking is open: answered here and the booking stays open, else the AI as before.
        const taps = source === 'voice' ? talk.answersText() : '';
        if ((await understandTurn(t, source, true)) === 'done') return 'done';
        await toAi(taps ? `${taps}\nSpoken: ${t}` : t);
        return 'sent';
      }
      if (decideTyped(t, source)) return 'done';
      const f = talk.free(t, chat.messages[chat.messages.length - 1], source, true);
      if (f === 'handled') return 'done';
      if (f === 'ai') {
        const u = await understandTurn(t, source, false);
        if (u === 'done') return 'done';
        // Not understood there ('chat'), or the endpoint failed: the old rules (a typo in a menu action, the words for an
        // open search), then the AI.
        const old = talk.free(t, chat.messages[chat.messages.length - 1], source);
        if (old === 'handled') return 'done';
        if (old !== 'ai') {
          if (old.run.kind === 'book') void talk.startBooking(old.run, old.said);
          else void guide.run(old.run, old.said, source);
          return 'done';
        }
        await toAi(t);
        return 'sent';
      }
      if (f.run.kind === 'book') void talk.startBooking(f.run, f.said);
      else void guide.run(f.run, f.said, source);
      return 'done';
    },
    [talk, chat, guide, carrier, understandTurn, decideTyped],
  );

  const pick = useCallback(
    (intent: GuideIntent, said: string) => {
      setView('chat');
      switch (intent.kind) {
        case 'book':
          return void talk.startBooking(intent, said);
        case 'say':
          return void route(intent.text);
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
    [guide, talk, route],
  );

  const sending = useRef(false);
  const submitNow = useCallback(
    async (t: string) => {
      const refs = attach.readyRefs.map(({ id, name, size, mimeType }) => ({ id, name, size, mimeType }));
      setView('chat');
      setDraft('');
      // A POD question keeps the files waiting in the composer and takes the text as its answer.
      if (refs.length > 0 && talk.keepsFiles()) {
        await talk.say(t);
        return;
      }
      attach.clear();
      if (refs.length > 0) {
        await chat.send(t, refs);
        return;
      }
      const source = voicePending.current ? ('voice' as const) : undefined;
      voicePending.current = false;
      await route(t, source);
    },
    [chat, attach, talk, route],
  );

  const submit = useCallback(
    async (text: string) => {
      const t = text.trim();
      // One send at a time: a second Enter or click before the first is under way does nothing.
      if (!t || sending.current || chat.streaming || guide.busy || thinking || attach.uploading || attach.hasFailed) return;
      sending.current = true;
      try {
        await submitNow(t);
      } finally {
        sending.current = false;
      }
    },
    [chat, guide, thinking, attach, submitNow],
  );

  // Spoken text lands in the message box for review: it is never sent (or confirmed) until the user presses Send.
  const voice = useAssistantVoice((t) => {
    setVoiceUsed(true);
    voicePending.current = true;
    setView('chat');
    setDraft((d) => (d.trim() ? `${d.trimEnd()} ${t}` : t));
    setFocusKey((k) => k + 1);
  });
  const { cancel: cancelVoice } = voice;
  useEffect(() => {
    if (!open) cancelVoice();
  }, [open, cancelVoice]);
  useEffect(() => {
    if (voice.phase !== 'idle') setVoiceUsed(true);
  }, [voice.phase]);

  const retry = () => {
    setDraft('');
    chat.retry();
  };

  const startNew = () => {
    chat.newChat();
    talk.reset();
    attach.clear();
    voicePending.current = false;
    setDraft('');
    setView('chat');
    setFocusKey((k) => k + 1);
    nearBottom.current = true;
  };

  const openConversation = async (id: string) => {
    // The last open wins; a chat that was replaced while it loaded reports null and changes nothing.
    // Cards and links come back with the messages; the last message also gets Main menu so there is a way on.
    const done = await chat.openConversation(id, (loaded: ChatMessage[]) =>
      loaded.map((m, i) => (i === loaded.length - 1 && m.role === 'assistant' && !m.guide ? { ...m, guide: { nav: [MENU_NAV] } } : m)),
    );
    if (done === null) return;
    if (done) {
      setView('chat');
      setDraft('');
      setFocusKey((k) => k + 1);
    } else toast({ tone: 'error', title: 'I could not open that chat. Please try again.' });
  };

  /** More options: the rest of a message's choices, as one list in a new message. No user bubble; the question stays open. */
  const more = useCallback(
    (m: ChatMessage) => {
      const g = m.guide;
      if (!g) return;
      const rest = mergeChips(g).slice(VISIBLE_CHOICES);
      if (!rest.length && !g.multi) return;
      chat.patchMessage(m.id, { expanded: true });
      chat.appendLocal([
        {
          id: localId('l'),
          role: 'assistant',
          content: g.multi ? 'Tick the ones you want, then press Done.' : m.talk ? 'Here are the other options.' : 'Here are some more things I can help with.',
          status: 'done',
          trips: [],
          at: new Date().toISOString(),
          guide: g.multi ? { multi: g.multi } : { list: rest },
        },
      ]);
    },
    [chat],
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
  // Only the newest form block can be sent; older ones are read-only (no duplicate or out-of-order submissions).
  const latestGroupId = [...chat.messages].reverse().find((x) => x.guide?.group)?.id;
  const live = talk.live;
  const selected = talk.selected;

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="assistant-popup"
        aria-label="Open AI assistant"
        data-testid="assistant-open"
        className={`fixed bottom-[76px] right-4 z-40 h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-float transition hover:scale-105 hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:bottom-6 md:right-6 ${open ? 'hidden' : 'flex'}`}
      >
        <Sparkle size={24} className="text-white" />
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
            ? 'fixed inset-0 z-50 flex flex-col overflow-hidden bg-canvas sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(680px,calc(100dvh-48px))] sm:w-[400px] sm:rounded-3xl sm:border sm:border-line sm:shadow-float md:bottom-6 md:right-6'
            : 'hidden'
        }
      >
        {/* Header */}
        {/* A dark teal bar with a soft shadow, so the header reads as the window's title bar. */}
        <div
          data-testid="assistant-header"
          className="relative z-10 flex min-h-[64px] shrink-0 items-center gap-3 bg-gradient-to-r from-brand-dark to-brand py-2.5 pl-4 pr-2.5 text-white shadow-[0_2px_10px_rgba(10,83,96,.28)]"
        >
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ring-2 ring-white/30">
            <Sparkle size={21} />
          </span>
          <div className="mr-auto min-w-0 flex-1">
            <h2 id="assistant-title" data-testid="assistant-title" className={`truncate ${TEXT.title} text-white`}>
              AI assistant
            </h2>
            <p data-testid="assistant-presence" className={`mt-0.5 flex min-w-0 items-start gap-1.5 ${TEXT.meta} text-white/85`}>
              <span className={`mt-[3px] h-2 w-2 shrink-0 rounded-full ring-2 ring-white/25 ${chat.streaming ? 'animate-pulse bg-[#FBBF24]' : 'bg-[#4ADE80]'}`} aria-hidden="true" />
              <span className="line-clamp-2">{chat.streaming ? 'Working on it…' : 'Online · asks before it changes anything'}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button type="button" onClick={startNew} className={HEAD_BTN_CLASS} data-testid="assistant-new-chat" title="New chat" aria-label="New chat">
              <svg {...icon}>
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setView((v) => (v === 'history' ? 'chat' : 'history'))}
              aria-pressed={view === 'history'}
              className={`${HEAD_BTN_CLASS} ${view === 'history' ? 'bg-white/20' : ''}`}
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

        {/* Body */}
        <div className="relative min-h-0 flex-1">
          <div ref={bodyRef} onScroll={onScroll} data-testid="assistant-body" className="h-full overflow-y-auto overflow-x-hidden px-4 py-3.5 sm:px-5">
            {view === 'history' ? (
              <div className="w-full rounded-2xl border border-line bg-white">
                <p className={`border-b border-line px-3 py-2 ${TEXT.subheading}`}>Past chats</p>
                <ConversationList conversations={chat.history} failed={chat.historyError} activeId={chat.conversationId} onLoad={chat.loadHistory} onOpen={openConversation} />
              </div>
            ) : (
              <>
                <ul ref={listRef} aria-live="polite" aria-label="Conversation" data-testid="assistant-messages" className="flex flex-col">
                  {chat.messages.map((m, i) => {
                    const prev = chat.messages.slice(0, i).reverse().find((x) => !x.hidden);
                    const isLast = i === lastIdx;
                    // A small centred date above the first message of each day ("Today").
                    const day = m.hidden ? '' : dayKey(m.at);
                    const newDay = !!day && day !== dayKey(prev?.at);
                    return (
                      <Fragment key={m.id}>
                      {newDay && (
                        <li role="separator" aria-label={dayName(day)} data-testid="assistant-day" className="my-2 flex items-center justify-center first:mt-0">
                          <span className={`rounded-full bg-line-faint px-2.5 py-0.5 ${TEXT.meta} font-medium text-ink-muted`}>{dayName(day)}</span>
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
                        onActionPatch={chat.patchAction}
                        onActionRefresh={(id) => chat.refreshActions(id)}
                        suggestions={isLast && !busy ? m.suggestions : undefined}
                        continueChip={isLast && !busy && m.role === 'assistant' && !m.talk && !m.guide && !m.action ? talk.continueChip() : null}
                        onGuidePick={pick}
                        onMore={more}
                        guideDisabled={busy}
                        isSelected={selected}
                        isLive={live}
                        superseded={!!m.guide?.group && m.id !== latestGroupId}
                        onGuideRetry={guide.retry}
                        editorFor={talk.editorFor}
                      />
                      </Fragment>
                    );
                  })}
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
              className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-ink px-3 py-1 text-[12px] font-semibold text-white shadow-float focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[40px]"
            >
              New messages ↓
            </button>
          )}
        </div>

        {/* Composer */}
        {view === 'chat' && (
          <div className="shrink-0 border-t border-line bg-white px-4 pb-3.5 pt-3 sm:px-5">
            <Composer
              secondary
              value={draft}
              onChange={setDraft}
              streaming={chat.streaming}
              busy={guide.busy || thinking}
              onSend={() => void submit(draft)}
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
                Your browser&apos;s speech service converts your voice to text. Check it, then press Send.
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
