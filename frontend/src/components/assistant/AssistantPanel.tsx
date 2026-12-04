'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useAssistantChat } from '@/hooks/useAssistantChat';
import { useAssistantAttachments } from '@/hooks/useAssistantAttachments';
import { Composer } from './Composer';
import { ConversationList } from './ConversationList';
import { MessageList } from './MessageList';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Focus returns here when the panel closes. */
  returnFocusRef: RefObject<HTMLElement>;
  /** Carrier or shipper desk: picks the starter questions. */
  carrier?: boolean;
}

const FOCUSABLE = 'button:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Chat assistant for both desks: side panel on desktop and tablet, full screen on phone.
 * Stays mounted while closed so a reply in progress and the open chat are kept; unmounting aborts the stream.
 */
export function AssistantPanel({ open, onClose, returnFocusRef, carrier = false }: Props) {
  const chat = useAssistantChat();
  const attach = useAssistantAttachments();
  const toast = useToast();
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [draft, setDraft] = useState('');
  const [focusKey, setFocusKey] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) {
      setView('chat');
      setFocusKey((k) => k + 1);
    } else if (wasOpen.current) returnFocusRef.current?.focus();
    wasOpen.current = open;
  }, [open, returnFocusRef]);

  // Keep the typed text when a send fails, so it can be edited and resent.
  useEffect(() => {
    if (chat.failedText) setDraft((d) => (d.trim() === '' ? chat.failedText! : d));
  }, [chat.failedText]);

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

  // Document-level: the composer is disabled while a reply streams, so focus can drop to the body.
  useEffect(() => {
    if (!open) return;
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, [open, onClose]);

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

  const openConversation = async (id: string) => {
    const ok = await chat.openConversation(id);
    if (ok) {
      setView('chat');
      setDraft('');
      setFocusKey((k) => k + 1);
    } else toast({ tone: 'error', title: 'That chat could not be opened. Please try again.' });
  };

  const startNew = () => {
    chat.newChat();
    attach.clear();
    setDraft('');
    setView('chat');
    setFocusKey((k) => k + 1);
  };

  return (
    <div className={open ? 'fixed inset-0 z-50 flex justify-end' : 'hidden'} onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-[rgba(23,33,43,.35)]" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="assistant-title"
        data-testid="assistant-panel"
        className="relative flex h-full w-full flex-col bg-white shadow-float sm:max-w-[480px] sm:rounded-l-2xl"
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <h2 id="assistant-title" className="mr-auto text-lg font-bold">
            Assistant
          </h2>
          <Button size="sm" variant="ghost" onClick={startNew} data-testid="assistant-new-chat">
            New chat
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={view === 'history'}
            onClick={() => setView((v) => (v === 'history' ? 'chat' : 'history'))}
            data-testid="assistant-history-toggle"
          >
            History
          </Button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            data-testid="assistant-close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted hover:bg-brand-tint"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {view === 'history' ? (
          <ConversationList
            conversations={chat.history}
            failed={chat.historyError}
            activeId={chat.conversationId}
            onLoad={chat.loadHistory}
            onOpen={openConversation}
          />
        ) : (
          <>
            <MessageList
              messages={chat.messages}
              statusLine={chat.statusLine}
              streaming={chat.streaming}
              carrier={carrier}
              onStarter={(q) => void submit(q)}
              onRetry={retry}
              onNavigate={onClose}
              onActionPatch={chat.patchAction}
              onActionRefresh={() => void chat.refreshActions()}
            />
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
          </>
        )}
      </div>
    </div>
  );
}
