'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useAssistantChat } from '@/hooks/useAssistantChat';
import { useAssistantAttachments } from '@/hooks/useAssistantAttachments';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { ASSISTANT_STARTERS, CARRIER_ASSISTANT_STARTERS } from '@/constants/assistant.constants';
import { useAssistantVoice } from '@/hooks/useAssistantVoice';
import { Composer, MicIcon, VoiceLangPicker } from './Composer';
import { ConversationList } from './ConversationList';
import { MessageBubble } from './MessageBubble';
import { StarterCards } from './SuggestionChips';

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
  const chat = useAssistantChat();
  const attach = useAssistantAttachments();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [draft, setDraft] = useState('');
  const [focusKey, setFocusKey] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView?.({ block: 'end' });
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

  const submit = useCallback(
    async (text: string) => {
      const t = text.trim();
      if (!t || chat.streaming || attach.uploading || attach.hasFailed) return;
      const files = attach.readyRefs.map(({ id, name, size, mimeType }) => ({ id, name, size, mimeType }));
      setView('chat');
      setDraft('');
      attach.clear();
      await chat.send(t, files);
    },
    [chat, attach],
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
    if (await chat.openConversation(id)) {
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

  const starters = carrier ? CARRIER_ASSISTANT_STARTERS : ASSISTANT_STARTERS;
  const headBtn =
    'inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-2 text-[12.5px] font-semibold text-ink-soft hover:bg-brand-tint hover:text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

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
        className={`fixed bottom-[76px] right-4 z-40 h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-float transition hover:scale-105 hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:bottom-6 md:right-6 ${open ? 'hidden sm:flex' : 'flex'}`}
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
        className={open ? 'fixed inset-0 z-50 bg-slate-900/30 p-4 backdrop-blur-md sm:p-6 lg:p-8' : 'hidden'}
      >
        <div className="mx-auto flex h-full w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-float">
        {/* Header */}
        <div className="flex items-center gap-2 border-b border-line bg-white px-3 py-2.5 sm:px-4">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-tint">
            <Sparkle size={18} />
          </span>
          <div className="mr-auto min-w-0">
            <h2 id="assistant-title" className="truncate text-[15px] font-bold leading-tight">
              AI assistant
            </h2>
            <p className="flex items-center gap-1.5 truncate text-[11.5px] text-ink-muted">
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${chat.streaming ? 'animate-pulse bg-attention' : 'bg-tone-success'}`} aria-hidden="true" />
              {chat.streaming ? 'Working on it…' : <>Online<span className="hidden sm:inline"> · asks before it changes anything</span></>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 rounded-xl bg-canvas p-0.5">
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
              className={`${headBtn} ${view === 'history' ? 'bg-brand-tint text-brand-dark' : ''}`}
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
            <svg {...icon} width={18} height={18}>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {view === 'history' ? (
            <div className="mx-auto w-full max-w-[720px] rounded-2xl border border-line bg-white">
              <p className="border-b border-line px-4 py-2.5 text-sm font-semibold">Past chats</p>
              <ConversationList
                conversations={chat.history}
                failed={chat.historyError}
                activeId={chat.conversationId}
                onLoad={chat.loadHistory}
                onOpen={openConversation}
              />
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
              {chat.messages.length === 0 && (
                <section className="flex flex-col gap-4 pt-2 sm:pt-6" aria-label="Welcome">
                  <div>
                    <h3 className="text-[22px] font-bold leading-tight text-ink sm:text-[26px]">How can I help?</h3>
                    <p className="mt-1 text-[14px] text-ink-muted">
                      I can look up{' '}
                      {carrier
                        ? 'shipments and quotes, assign a truck, mark a shipment delivered or attach a POD.'
                        : 'shipments, approvals and quotes, book a truck or award a quote.'}{' '}
                      Nothing changes until you press Confirm.
                    </p>
                  </div>
                  {voice.enabled && voice.phase === 'idle' && (
                    <div className="rounded-2xl border border-brand/20 bg-brand-soft p-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void voice.start()}
                          aria-pressed={false}
                          aria-label="Start voice input"
                          data-testid="assistant-mic"
                          className="inline-flex min-h-[52px] items-center gap-2.5 rounded-xl bg-brand px-5 text-[15px] font-semibold text-white shadow-sm hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        >
                          <MicIcon size={22} />
                          Speak your booking
                        </button>
                        <VoiceLangPicker voice={voice} />
                      </div>
                      <p className="mt-2.5 text-[12.5px] text-ink-soft" data-testid="assistant-voice-hint">
                        Speak in any language — e.g. &apos;Kal Bhiwandi se Pune, 32 feet, 200 bags atta, 10 ton&apos;
                      </p>
                      {voice.mode === 'browser' && (
                        <p className="mt-1 text-[12px] text-ink-muted" data-testid="assistant-voice-privacy">
                          Your browser&apos;s speech service converts your voice to text.
                        </p>
                      )}
                    </div>
                  )}
                  <div>
                    <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-muted">Or start with</p>
                    <StarterCards items={starters} onPick={(q) => void submit(q)} testId="assistant-starter" label="Suggested questions" disabled={chat.streaming} />
                  </div>
                </section>
              )}
              <ul aria-live="polite" aria-label="Conversation" data-testid="assistant-messages" className="flex flex-col gap-4">
                {chat.messages.map((m, i) => (
                  <MessageBubble
                    key={m.id}
                    message={m}
                    statusLine={chat.statusLine}
                    canRetry={!chat.streaming && i === chat.messages.length - 1}
                    onRetry={retry}
                    onNavigate={close}
                    onActionPatch={chat.patchAction}
                    onActionRefresh={() => void chat.refreshActions()}
                    suggestions={i === chat.messages.length - 1 && !chat.streaming ? m.suggestions : undefined}
                    onSuggest={(t) => void submit(t)}
                    onSubmitForm={i === chat.messages.length - 1 && !chat.streaming ? (t) => void submit(t) : undefined}
                    formAnswersRef={formAnswersRef}
                  />
                ))}
              </ul>
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Composer */}
        {view === 'chat' && (
          <div className="border-t border-line bg-white px-3 pb-2 pt-2.5">
            <div className="mx-auto w-full max-w-[720px]">
            {voiceQueue.length > 0 && (
              <p role="status" data-testid="assistant-voice-queued" className="mb-1.5 truncate rounded-lg bg-brand-tint px-3 py-1.5 text-[12.5px] text-brand-dark">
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
            <p className="mt-1 text-center text-[11px] text-ink-muted">Answers use only your company&apos;s data.</p>
            </div>
          </div>
        )}
        </div>
      </div>
    </>
  );
}
