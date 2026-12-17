'use client';

<<<<<<< HEAD
<<<<<<< HEAD
import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
=======
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
>>>>>>> origin/main
=======
import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
import { useToast } from '@/components/ui/Toast';
import { useAssistantChat } from '@/hooks/useAssistantChat';
import { useAssistantAttachments } from '@/hooks/useAssistantAttachments';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { GUIDE_GREETING, GUIDE_MENU } from '@/constants/assistant.constants';
import { carrierMenu } from '@/utils/assistant-guide.carrier';
import { HEAD_BTN_CLASS, TEXT } from '@/constants/assistant.styles';
import { MENU_NAV } from '@/utils/assistant-guide.utils';
import { useAssistantGuide } from '@/hooks/useAssistantGuide';
import { useAuth } from '@/lib/auth';
import type { ChatMessage, GuideIntent } from '@/types/assistant.types';
import { useAssistantVoice } from '@/hooks/useAssistantVoice';
import { Composer, MicIcon, VoiceLangPicker } from './Composer';
import { ConversationList } from './ConversationList';
import { MessageBubble } from './MessageBubble';
import { StarterCards, SuggestionChips } from './SuggestionChips';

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

const FOCUSABLE = 'button:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

const icon = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/**
 * AI assistant for both desks: a floating button bottom right that opens a chat modal that fills the
 * viewport with an inset gap. Stays mounted while closed, so the open chat and a reply in progress are kept.
 */
export function AssistantPopup({ carrier = false }: { carrier?: boolean }) {
  const chat = useAssistantChat(carrier);
  const { user } = useAuth();
  // One guided chat for both workspaces: the workspace picks the steps, the user's roles pick the options.
  const env = useMemo(() => ({ carrier, user }), [carrier, user]);
  const guide = useAssistantGuide(chat, env);
  const menu = useMemo(() => (carrier ? carrierMenu(user) : GUIDE_MENU), [carrier, user]);
  const attach = useAssistantAttachments();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [draft, setDraft] = useState('');
  const [focusKey, setFocusKey] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const arrived = useRef<{ id?: string; status?: string }>({});
  const streamed = useRef<Set<string>>(new Set());
  const wasOpen = useRef(false);
  const last = chat.messages[chat.messages.length - 1];

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (open) {
      setView('chat');
      setFocusKey((k) => k + 1);
    } else if (wasOpen.current) fabRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  // Scrolling: streaming text is followed to its end. A reply that arrives whole and is taller than the view is shown
  // from its start (its top is what answers the click); anything else shows the newest message's end.
  useEffect(() => {
    if (!open) return;
    const body = bodyRef.current;
    const el = listRef.current?.lastElementChild as HTMLElement | null | undefined;
    if (last?.status === 'streaming' && last.content) streamed.current.add(last.id);
    const justArrived =
      last?.role === 'assistant' && last.status === 'done' && (arrived.current.id !== last.id || arrived.current.status !== 'done');
    arrived.current = { id: last?.id, status: last?.status };
    if (justArrived && body && el && !streamed.current.has(last!.id) && el.offsetHeight > body.clientHeight - 24) {
      const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8;
      body.scrollTop = Math.max(0, top);
      return;
    }
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [open, chat.messages.length, last?.content, last?.status, last?.form?.id, chat.statusLine]);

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

  // Guided options in both workspaces; typed and spoken text still go to the AI.
  const guided = true;
  const pick = useCallback(
    (intent: GuideIntent, said: string) => {
      setView('chat');
      if (intent.kind === 'other') setFocusKey((k) => k + 1);
      void guide.run(intent, said);
    },
    [guide],
  );

  const submit = useCallback(
    async (text: string) => {
      const t = text.trim();
      if (!t || chat.streaming || guide.busy || attach.uploading || attach.hasFailed) return;
      const files = attach.readyRefs.map(({ id, name, size, mimeType }) => ({ id, name, size, mimeType }));
      setView('chat');
      setDraft('');
      attach.clear();
      if (guided && files.length === 0) {
        // Typed text answers an open search (a shipment number, a carrier name)...
        const l = chat.messages[chat.messages.length - 1];
        const search = l?.role === 'assistant' && l.status === 'done' ? l.guide?.search : undefined;
        if (search)
          return guide.run(
            search.target === 'load'
              ? { kind: 'cSearch', q: t }
              : search.target === 'shipment'
                ? { kind: 'search', q: t }
                : { kind: 'carrierList', q: t },
            t,
          );
        // ...a carrier typing a shipment number gets that shipment's card and next steps...
        if (carrier && /^SH-?\d+$/i.test(t)) return guide.run({ kind: 'cSearch', q: t.toUpperCase() }, t);
        // ...and a menu option typed out runs that option; anything else goes to the AI.
        const option = menu.find((o) => o.label.toLowerCase() === t.toLowerCase().replace(/[.!?]+$/, ''));
        if (option && option.intent.kind !== 'other') return guide.run(option.intent, t);
      }
      await chat.send(t, files);
    },
    [chat, guide, guided, attach, menu, carrier],
  );

  // Spoken text goes through the same path as typed text, marked as voice.
  const formAnswersRef = useRef<(() => string) | null>(null);
  const [voiceQueue, setVoiceQueue] = useState<string[]>([]);
  const sendVoiceNow = useCallback(
    async (text: string) => {
      const l = chat.messages[chat.messages.length - 1];
      // A spoken answer continues the open question card: send the taps so far plus what was said, as one message.
      const taps = l?.role === 'assistant' && l.status === 'done' && l.form ? formAnswersRef.current?.() : '';
      setView('chat');
      await chat.send(taps ? `${taps}\nSpoken: ${text}` : text, [], 'voice');
    },
    [chat],
  );
  // Never drop spoken text: while a reply is streaming it waits, then goes out.
  const voice = useAssistantVoice((t) => {
    if (chat.streaming) setVoiceQueue((q) => [...q, t]);
    else void sendVoiceNow(t);
  });
  useEffect(() => {
    if (chat.streaming || voiceQueue.length === 0) return;
    const t = voiceQueue.join(' ');
    setVoiceQueue([]);
    void sendVoiceNow(t);
  }, [chat.streaming, voiceQueue, sendVoiceNow]);
  const { cancel: cancelVoice } = voice;
  useEffect(() => {
    if (!open) cancelVoice();
  }, [open, cancelVoice]);

  const retry = () => {
    setDraft('');
    chat.retry();
  };

  const startNew = () => {
    chat.newChat();
    attach.clear();
    setDraft('');
    setView('chat');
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
      setView('chat');
      setDraft('');
      setFocusKey((k) => k + 1);
    } else toast({ tone: 'error', title: 'That chat could not be opened. Please try again.' });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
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

<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  const starters = carrier ? CARRIER_ASSISTANT_STARTERS : ASSISTANT_STARTERS;
  const headBtn =
    'inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-full px-2 text-[12.5px] font-semibold text-white hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white';

  // Time each message was sent or received on this device (messages carry no timestamp of their own).
  const seen = useRef(new Map<string, Date>());
  const timeOf = (id: string) => {
    let t = seen.current.get(id);
    if (!t) {
      t = new Date();
      seen.current.set(id, t);
    }
    return t;
  };
  const showChips = !!last && !chat.streaming && last.status === 'done' && !last.form && !!last.suggestions?.length;
<<<<<<< HEAD
=======
  const firstName = (user?.name ?? '').trim().split(/\s+/)[0];
  const busy = chat.streaming || guide.busy;
  const headBtn = HEAD_BTN_CLASS;
>>>>>>> origin/main
=======
  const firstName = (user?.name ?? '').trim().split(/\s+/)[0];
  const busy = chat.streaming || guide.busy;
  const headBtn = HEAD_BTN_CLASS;
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="assistant-popup"
        aria-label={open ? 'Close AI assistant' : 'Open AI assistant'}
        data-testid="assistant-open"
        className={`fixed bottom-[calc(80px+env(safe-area-inset-bottom))] right-4 z-40 h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-float transition hover:scale-105 hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:bottom-6 md:right-6 ${open ? 'hidden sm:flex' : 'flex'}`}
      >
        {open ? (
          <svg {...icon} width={22} height={22}>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        ) : (
          <Sparkle size={24} className="text-white" />
        )}
        {chat.streaming && !open && (
          <span className="absolute right-0.5 top-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-attention" />
        )}
      </button>

      <div
        id="assistant-popup"
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="assistant-title"
        data-testid="assistant-panel"
        onKeyDown={onKeyDown}
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        className={open ? 'fixed inset-0 z-50 bg-slate-900/30 p-0 backdrop-blur-md sm:p-6 lg:p-8' : 'hidden'}
      >
        <div className="mx-auto flex h-full w-full max-w-[1400px] flex-col overflow-hidden border-line bg-canvas shadow-float sm:rounded-2xl sm:border">
        {/* Header */}
        <div className="flex items-center gap-2 bg-brand px-3 py-2 text-white sm:px-4">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white">
            <Sparkle size={20} />
          </span>
          <div className="mr-auto min-w-0">
            <h2 id="assistant-title" className="truncate text-[16px] font-bold leading-tight">
              AI assistant
            </h2>
            <p className="truncate text-[12px] text-white/90" data-testid="assistant-presence">
              {chat.streaming ? 'typing…' : <>online<span className="hidden sm:inline"> · asks before it changes anything</span></>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        className={open ? 'fixed inset-0 z-50 bg-slate-900/30 p-0 backdrop-blur-md sm:p-3 lg:p-4' : 'hidden'}
      >
        <div className="mx-auto flex h-full w-full max-w-[920px] flex-col overflow-hidden bg-canvas shadow-float sm:rounded-2xl sm:border sm:border-line">
        {/* Header */}
        <div
          data-testid="assistant-header"
          className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-white px-3"
          title="Answers use only your company's data. In the box below, Enter sends and Shift+Enter adds a line."
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-tint">
            <Sparkle size={15} />
          </span>
          <div className="mr-auto min-w-0">
            <h2 id="assistant-title" className={`truncate ${TEXT.title}`}>
              AI assistant
            </h2>
            <p className={`flex items-center gap-1.5 truncate ${TEXT.meta} text-ink-muted`}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${chat.streaming ? 'animate-pulse bg-attention' : 'bg-tone-success'}`} aria-hidden="true" />
              {chat.streaming ? (
                'Working on it…'
              ) : (
                <>
                  Online<span className="hidden sm:inline"> · asks before it changes anything · uses only your company&apos;s data</span>
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {guided && chat.messages.length > 0 && (
              <button
                type="button"
                onClick={() => pick({ kind: 'menu' }, 'Main menu')}
                disabled={busy}
                className={headBtn}
                data-testid="assistant-menu"
                title="Main menu"
              >
                <svg {...icon}>
                  <path d="M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z" />
                </svg>
                <span className="hidden sm:inline">Menu</span>
              </button>
            )}
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
            <button type="button" onClick={startNew} className={headBtn} data-testid="assistant-new-chat" title="New chat">
              <svg {...icon}>
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span className="sr-only">New chat</span>
            </button>
            <button
              type="button"
              onClick={() => setView((v) => (v === 'history' ? 'chat' : 'history'))}
              aria-pressed={view === 'history'}
              className={`${headBtn} ${view === 'history' ? 'bg-white/25' : ''}`}
              data-testid="assistant-history-toggle"
              title="Past chats"
            >
              <svg {...icon}>
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />
              </svg>
              <span className="sr-only">Past chats</span>
            </button>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close assistant"
            title="Close"
            data-testid="assistant-close"
            className={headBtn}
          >
            <svg {...icon} width={16} height={16}>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Body */}
<<<<<<< HEAD
<<<<<<< HEAD
        <div className={`flex-1 overflow-y-auto px-3 py-4 ${view === 'chat' ? 'chat-wallpaper' : ''}`}>
=======
        <div ref={bodyRef} data-testid="assistant-body" className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
>>>>>>> origin/main
=======
        <div className={`flex-1 overflow-y-auto px-3 py-4 ${view === 'chat' ? 'chat-wallpaper' : ''}`}>
        <div ref={bodyRef} data-testid="assistant-body" className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          {view === 'history' ? (
            <div className="w-full rounded-xl border border-line bg-white">
              <p className={`border-b border-line px-3 py-2 ${TEXT.subheading}`}>Past chats</p>
              <ConversationList
                conversations={chat.history}
                failed={chat.historyError}
                activeId={chat.conversationId}
                onLoad={chat.loadHistory}
                onOpen={openConversation}
              />
            </div>
          ) : (
            <div className="flex w-full flex-col gap-3">
              {chat.messages.length === 0 && (
<<<<<<< HEAD
<<<<<<< HEAD
                <section className="flex flex-col gap-4 pt-2 sm:pt-6" aria-label="Welcome" data-testid="assistant-empty">
=======
                <section className="flex flex-col gap-3 pt-1" aria-label="Welcome" data-testid="assistant-empty">
>>>>>>> origin/main
=======
                <section className="flex flex-col gap-4 pt-2 sm:pt-6" aria-label="Welcome" data-testid="assistant-empty">
                <section className="flex flex-col gap-3 pt-1" aria-label="Welcome" data-testid="assistant-empty">
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
                  <div>
                    <h3 className={`${TEXT.welcome} text-ink`}>
                      Hi{firstName ? ` ${firstName}` : ''}! {GUIDE_GREETING}
                    </h3>
                    <p className={`mt-0.5 ${TEXT.support} text-ink-muted`}>
                      {carrier
                        ? 'Pick an option to start: I will show your shipments, trucks and drivers to choose from. You can also type or speak.'
                        : 'Pick an option to start; I will show you the choices for each step. You can also type or speak.'}{' '}
                      Nothing changes until you press Confirm.
                    </p>
                  </div>
                  {guided && (
                    <StarterCards
                      items={menu.map((o) => o.label)}
                      onPick={(label) => {
                        const o = menu.find((x) => x.label === label);
                        if (o) pick(o.intent, o.label);
                      }}
                      testId="assistant-starter"
                      label="What would you like to do?"
                      disabled={busy}
                    />
                  )}
                  {voice.enabled && voice.phase === 'idle' && (
                    <div className="rounded-xl border border-brand/20 bg-brand-soft p-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void voice.start()}
                          aria-pressed={false}
                          aria-label="Start voice input"
                          data-testid="assistant-mic"
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-white shadow-sm hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[44px]"
                        >
                          <MicIcon size={18} />
                          {carrier ? 'Speak your request' : 'Speak your booking'}
                        </button>
                        <VoiceLangPicker voice={voice} />
                      </div>
                      <p className="mt-2 text-[12px] text-ink-soft" data-testid="assistant-voice-hint">
                        {carrier
                          ? 'Speak in any language — e.g. ‘SH-1042 reached the drop’ or ‘Which shipments need a truck?’'
                          : "Speak in any language — e.g. 'Kal Bhiwandi se Pune, 32 feet, 200 bags atta, 10 ton'"}
                      </p>
                      {voice.mode === 'browser' && (
                        <p className="mt-1 text-[12px] text-ink-muted" data-testid="assistant-voice-privacy">
                          Your browser&apos;s speech service converts your voice to text.
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
              <ul aria-live="polite" aria-label="Conversation" data-testid="assistant-messages" className="flex flex-col gap-0.5">
                {chat.messages.map((m, i) => {
                  const prev = chat.messages[i - 1];
                  const next = chat.messages[i + 1];
                  const time = timeOf(m.id);
                  const newDay = !prev || !sameDay(timeOf(prev.id), time);
                  const delivered = !!next && next.role === 'assistant' && (next.content !== '' || next.status !== 'streaming');
                  return (
                    <Fragment key={m.id}>
                      {newDay && (
                        <li role="separator" aria-label={dayLabel(time)} className="my-2 flex justify-center">
                          <span className="rounded-lg bg-white/90 px-3 py-1 text-[12px] font-medium text-ink-soft shadow-[0_1px_1px_rgba(23,33,43,.12)]">
                            {dayLabel(time)}
                          </span>
                        </li>
                      )}
                      <MessageBubble
                        message={m}
                        statusLine={chat.statusLine}
                        canRetry={!chat.streaming && i === chat.messages.length - 1}
                        onRetry={retry}
                        onNavigate={close}
                        onActionPatch={chat.patchAction}
                        onActionRefresh={() => void chat.refreshActions()}
                        onActionSwitch={chat.switchAction}
                        onSubmitForm={i === chat.messages.length - 1 && !chat.streaming ? (t) => void submit(t) : undefined}
                        formAnswersRef={formAnswersRef}
                        time={time}
                        first={newDay || !prev || prev.role !== m.role}
                        delivered={delivered}
                      />
                    </Fragment>
                  );
                })}
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
              <ul ref={listRef} aria-live="polite" aria-label="Conversation" data-testid="assistant-messages" className="flex flex-col gap-3">
                {chat.messages.map((m, i) => (
                  <MessageBubble
                    key={m.id}
                    message={m}
                    statusLine={chat.statusLine}
                    carrier={carrier}
                    canRetry={!chat.streaming && i === chat.messages.length - 1}
                    onRetry={retry}
                    onNavigate={close}
                    onActionPatch={chat.patchAction}
                    onActionRefresh={() => void chat.refreshActions()}
                    suggestions={i === chat.messages.length - 1 && !busy ? m.suggestions : undefined}
                    onSuggest={(t) => void submit(t)}
                    onSubmitForm={
                      i === chat.messages.length - 1 && !busy
                        ? (t, values) => {
                            if (m.form?.guided === 'booking') return void guide.submitBooking(t, values);
                            if (m.form?.guided === 'action' && m.form.guideAction) {
                              // The signed POD photo waiting in the composer goes with the form's answers.
                              const ids = m.form.guideAction.withFiles ? attach.readyRefs.map((f) => f.id) : [];
                              if (ids.length) attach.clear();
                              return void guide.submitAction(m.form.guideAction, t, values, ids);
                            }
                            void submit(t);
                          }
                        : undefined
                    }
                    formAnswersRef={formAnswersRef}
                    onGuidePick={pick}
                    guideDisabled={busy}
                    onGuideRetry={guide.retry}
                  />
                ))}
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
              </ul>
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Composer */}
        {view === 'chat' && (
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          <div className="border-t border-line bg-chat-bg px-3 pb-2 pt-2.5">
            <div className="mx-auto w-full max-w-[720px]">
            {showChips && (
              <div className="mb-2">
                <SuggestionChips items={last!.suggestions!.slice(0, 4)} onPick={(t) => void submit(t)} testId="assistant-suggestion" />
              </div>
            )}
<<<<<<< HEAD
=======
          <div className="shrink-0 border-t border-line bg-white px-3 py-2">
            <div className="w-full">
>>>>>>> origin/main
=======
          <div className="shrink-0 border-t border-line bg-white px-3 py-2">
            <div className="w-full">
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
            {voiceQueue.length > 0 && (
              <p role="status" data-testid="assistant-voice-queued" className={`mb-1.5 truncate rounded-lg bg-brand-tint px-3 py-1 ${TEXT.small} text-brand-dark`}>
                Heard “{voiceQueue.join(' ')}” — sending when the reply is ready.
              </p>
            )}
            <Composer
              secondary
              value={draft}
              onChange={setDraft}
              streaming={chat.streaming}
              onSend={() => void submit(draft)}
              onStop={chat.stop}
              focusKey={focusKey}
              attachments={attach.items}
              attachProblems={attach.problems}
              onAttach={attach.add}
              onRemoveAttachment={attach.remove}
              voice={voice}
              showMic={chat.messages.length > 0}
            />
            </div>
          </div>
        )}
        </div>
      </div>
    </>
  );
}
