'use client';

/**
 * Keeps the open chat across a page refresh (see utils/assistant-persist.utils.ts): saves a snapshot of the messages,
 * the conversation, the open booking question and the composer text; puts it back before any greeting. Never sends or
 * confirms anything on restore; a card's real state is read from the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, tokenStore } from '@/lib/api';
import {
  readSnapshot,
  removeSnapshot,
  snapshotKey,
  writeSnapshot,
} from '@/utils/assistant-persist.utils';
import type { ChatMessage, ConversationDetailResponse } from '@/types/assistant.types';
import type { useAssistantChat } from '@/hooks/useAssistantChat';
import type { useAssistantTalk } from '@/hooks/useAssistantTalk';

type Chat = ReturnType<typeof useAssistantChat>;
type Talk = ReturnType<typeof useAssistantTalk>;

interface Args {
  chat: Chat;
  talk: Talk;
  userId: string | null;
  carrier: boolean;
  open: boolean;
  setOpen: (v: boolean) => void;
  draft: string;
  setDraft: (v: string) => void;
  unread: number;
  setUnread: (n: number) => void;
  chats: {
    openKey: string | null;
    drafts: Record<string, string>;
    restore: (key: string | null, drafts: Record<string, string>) => void;
    reset: () => void;
  };
}

const INTERRUPTED = { code: 'INTERRUPTED', message: 'This reply was interrupted when the page was refreshed.', retryable: true };

/** A reply that was still loading is never left spinning: its text if the server finished it, else an error with Try again. */
function settleLoading(messages: ChatMessage[]): { items: ChatMessage[]; waiting: string | null } {
  let waiting: string | null = null;
  const items = messages.map((m) => {
    if (m.status !== 'streaming') return m;
    // The browser's own typing indicators just go.
    if (m.id.startsWith('t-') || m.pendingLabel) {
      if (!m.id.startsWith('a-')) return { ...m, hidden: true, status: 'done' as const, pendingLabel: undefined };
    }
    waiting = m.id;
    return { ...m, status: 'error' as const, error: INTERRUPTED, pendingLabel: undefined };
  });
  return { items, waiting };
}

export function useAssistantPersist({ chat, talk, userId, carrier, open, setOpen, draft, setDraft, unread, setUnread, chats }: Args) {
  const [ready, setReady] = useState(false);
  const key = userId ? snapshotKey(userId, carrier) : null;
  const restoredFor = useRef<string | null>(null);
  const latest = useRef({ chat, talk, open, draft, unread, chats });
  latest.current = { chat, talk, open, draft, unread, chats };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(() => {
    // Signed out (or another session): nothing is saved.
    if (!key || !tokenStore.get()) return;
    const { chat: c, talk: t, open: o, draft: d, unread: u, chats: k } = latest.current;
    const open = t.snapshot();
    if (c.messages.length === 0 && !open && !c.conversationId) return removeSnapshot(key);
    writeSnapshot(key, { v: 1, conversationId: c.conversationId, open: o, draft: d, unread: u, messages: c.messages, talk: open, chat: k.openKey, drafts: k.drafts });
  }, [key]);

  // Put the saved chat back, before anything is greeted.
  useEffect(() => {
    if (!key) {
      // Signed out: nothing may be saved until a user is back.
      if (restoredFor.current) {
        restoredFor.current = ''; // the next user counts as a change
        setReady(false);
      }
      return;
    }
    if (restoredFor.current === key) return;
    const changed = restoredFor.current !== null; // another user in the same mounted popup
    restoredFor.current = key;
    const snap = readSnapshot(key);
    if (!snap) {
      if (changed) {
        // Never carry the previous user's chat over: start clean.
        chat.newChat();
        talk.reset();
        setDraft('');
        chats.reset();
        setUnread(0);
        setOpen(false);
      }
      setReady(true);
      return;
    }
    const { items, waiting: stuck } = settleLoading(snap.messages);
    // A reply kept from an earlier conversation cannot be taken from the current one.
    const waiting = snap.messages.some((m) => m.id === stuck && m.archived) ? null : stuck;
    chat.restoreState(items, snap.conversationId);
    talk.restore(snap.talk);
    setOpen(snap.open);
    setDraft(snap.draft ?? '');
    chats.restore(snap.chat ?? null, snap.drafts ?? {});
    setUnread(snap.open ? 0 : snap.unread ?? 0);
    setReady(true);
    // Cards kept from earlier conversations show their real state too.
    const earlier = new Set(items.filter((m) => m.action?.status === 'PENDING' && m.conversationId).map((m) => m.conversationId!));
    for (const old of earlier)
      void api<ConversationDetailResponse>(`/assistant/conversations/${encodeURIComponent(old)}`).then(
        (r) => r.messages.forEach((m) => m.action && chat.patchAction(m.action.id, m.action)),
        () => undefined,
      );
    const id = snap.conversationId;
    if (!id) return;
    // Cards show their real state; a reply that finished meanwhile is taken from the server.
    void (async () => {
      try {
        const r = await api<ConversationDetailResponse>(`/assistant/conversations/${encodeURIComponent(id)}`);
        for (const m of r.messages) if (m.action) chat.patchAction(m.action.id, m.action);
        const lastServer = r.messages[r.messages.length - 1];
        if (waiting && lastServer?.role === 'assistant' && lastServer.content)
          chat.patchMessage(waiting, { content: lastServer.content, status: 'done', error: undefined, action: lastServer.action ?? null, suggestions: lastServer.suggestions });
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          // The conversation is gone: start clean.
          chat.newChat(true);
          talk.reset();
          setDraft('');
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Save on every change (debounced) and when the page is left.
  useEffect(() => {
    if (!ready || !key || restoredFor.current !== key) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 250);
  });
  useEffect(() => {
    if (!ready) return;
    const onHide = () => save();
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [ready, save]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return { ready };
}
