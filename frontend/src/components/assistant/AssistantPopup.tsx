'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useAssistantChat } from '@/hooks/useAssistantChat';
import { useAssistantAttachments } from '@/hooks/useAssistantAttachments';
import { AiBubble, Sparkle } from '@/components/dashboard/AiInsightParts';
import { ASSISTANT_STARTERS, CARRIER_ASSISTANT_STARTERS } from '@/constants/assistant.constants';
import { Composer } from './Composer';
import { ConversationList } from './ConversationList';
import { MessageBubble } from './MessageBubble';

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
 * AI assistant for both desks: a floating button bottom right that opens a chat popup (full screen on
 * phone). Stays mounted while closed, so the open chat and a reply in progress are kept.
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
  }, [open, chat.messages.length, last?.content, chat.statusLine]);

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
    'inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-semibold text-ink-soft hover:bg-brand-tint hover:text-brand-dark';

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
        className={
          open
            ? 'fixed inset-0 z-50 flex flex-col overflow-hidden bg-canvas sm:inset-auto sm:bottom-[92px] sm:right-6 sm:h-[min(640px,calc(100vh-120px))] sm:w-[400px] sm:rounded-2xl sm:border sm:border-line sm:shadow-float'
            : 'hidden'
        }
      >
        {/* Header */}
        <div className="flex items-center gap-1 border-b border-line bg-white px-3 py-2.5">
          <span className="mr-1 inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-tint">
            <Sparkle size={16} />
          </span>
          <div className="mr-auto min-w-0">
            <h2 id="assistant-title" className="text-[15px] font-bold leading-tight">
              AI assistant
            </h2>
            <p className="text-[11.5px] text-ink-muted">Asks before it changes anything</p>
          </div>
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
          <button
            type="button"
            onClick={close}
            aria-label="Close assistant"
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
            <div className="rounded-2xl border border-line bg-white">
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
            <div className="flex flex-col gap-4">
              <AiBubble>
                <p className="text-sm">
                  Hi! I can look up{' '}
                  {carrier
                    ? 'shipments and quotes, assign a truck, mark a shipment delivered or attach a POD.'
                    : 'shipments, approvals and quotes, book a truck or award a quote.'}{' '}
                  Nothing changes until you press Confirm.
                </p>
                {chat.messages.length === 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {starters.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void submit(q)}
                        disabled={chat.streaming}
                        data-testid="assistant-starter"
                        className="min-h-[30px] rounded-full border border-line-strong bg-white px-3 text-[12px] font-medium hover:border-brand hover:bg-brand-tint disabled:opacity-60"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </AiBubble>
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
            <Composer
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
            />
            <p className="mt-1 text-center text-[10.5px] text-ink-muted">Answers use only your company&apos;s data.</p>
          </div>
        )}
      </div>
    </>
  );
}
