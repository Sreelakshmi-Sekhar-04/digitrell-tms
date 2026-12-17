'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, apiStream } from '@/lib/api';
import { parseSse } from '@/utils/sse.utils';
import { streamChatError, toChatError } from '@/utils/assistant.utils';
import type {
  AssistantAction,
  AssistantConversation,
  AttachmentRef,
  ChatMessage,
  ConversationDetailResponse,
  ConversationListResponse,
} from '@/types/assistant.types';

let seq = 0;
const localId = (p: string) => `${p}-${Date.now()}-${++seq}`;

/** Messages, streaming state, history and abort for the shipper chat assistant. */
export function useAssistantChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [history, setHistory] = useState<AssistantConversation[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const convRef = useRef<string | null>(null);

  const patchLast = useCallback((id: string, patch: (m: ChatMessage) => Partial<ChatMessage>) => {
    setMessages((all) => all.map((m) => (m.id === id ? { ...m, ...patch(m) } : m)));
  }, []);

  const abort = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => abort, [abort]);

  const send = useCallback(
    async (raw: string, files: AttachmentRef[] = [], source?: 'voice'): Promise<boolean> => {
      const text = raw.trim();
      if ((!text && files.length === 0) || abortRef.current) return false;
      const ac = new AbortController();
      abortRef.current = ac;
      const replyId = localId('a');
      setMessages((all) => [
        ...all,
        { id: localId('u'), role: 'user', content: text, status: 'done', trips: [], attachments: files, ...(source ? { source } : {}) },
        { id: replyId, role: 'assistant', content: '', status: 'streaming', trips: [] },
      ]);
      setStreaming(true);
      setStatusLine(null);
      let finished = false;
      try {
        const res = await apiStream(
          '/assistant/messages/stream',
          { message: text, ...(source ? { source } : {}), ...(files.length ? { attachmentIds: files.map((f) => f.id) } : {}), ...(convRef.current ? { conversationId: convRef.current } : {}) },
          ac.signal,
        );
        if (!res.body) throw new Error('no body');
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSse(buffer);
          buffer = parsed.rest;
          for (const ev of parsed.events) {
            if (ev.event === 'conversation') {
              convRef.current = ev.data.conversationId;
              setConversationId(ev.data.conversationId);
            } else if (ev.event === 'tool') {
              setStatusLine(ev.data.label);
            } else if (ev.event === 'status') {
              // For example "The AI service is busy, retrying in 8 s..." while Azure throttles.
              setStatusLine(ev.data.text);
            } else if (ev.event === 'delta') {
              setStatusLine(null);
              patchLast(replyId, (m) => ({ content: m.content + ev.data.text }));
            } else if (ev.event === 'action') {
              patchLast(replyId, () => ({ action: ev.data }));
            } else if (ev.event === 'done') {
              finished = true;
              patchLast(replyId, () => ({ content: ev.data.reply, trips: ev.data.trips ?? [], ...(ev.data.action ? { action: ev.data.action } : {}), suggestions: ev.data.suggestions, form: ev.data.form, status: 'done' }));
            } else if (ev.event === 'error') {
              finished = true;
              patchLast(replyId, () => ({ status: 'error', error: streamChatError(ev.data.code) }));
            }
          }
        }
        if (!finished) patchLast(replyId, () => ({ status: 'error', error: toChatError(null) }));
      } catch (e) {
        if (ac.signal.aborted) patchLast(replyId, (m) => ({ status: 'stopped', content: m.content }));
        else patchLast(replyId, () => ({ status: 'error', error: toChatError(e) }));
      } finally {
        // A newer send owns the state; only reset when nothing newer is running.
        if (abortRef.current === ac || abortRef.current === null) {
          abortRef.current = null;
          setStreaming(false);
          setStatusLine(null);
        }
      }
      return true;
    },
    [patchLast],
  );

  /** Drops the failed exchange and sends the same text again. */
  const retry = useCallback(() => {
    if (abortRef.current) return;
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setMessages((all) => all.slice(0, all.length - 2));
    void send(lastUser.content, lastUser.attachments ?? [], lastUser.source);
  }, [messages, send]);

  /** Text of the last user message when the exchange after it failed (to put back in the composer). */
  const failedText = (() => {
    const last = messages[messages.length - 1];
    const prev = messages[messages.length - 2];
    return last?.status === 'error' && prev?.role === 'user' ? prev.content : null;
  })();

  const newChat = useCallback(() => {
    abort();
    convRef.current = null;
    setConversationId(null);
    setMessages([]);
    setStreaming(false);
    setStatusLine(null);
  }, [abort]);

  const loadHistory = useCallback(async () => {
    setHistoryError(false);
    try {
      const r = await api<ConversationListResponse>('/assistant/conversations');
      setHistory(r.conversations);
    } catch {
      setHistoryError(true);
    }
  }, []);

  const openConversation = useCallback(
    async (id: string): Promise<boolean> => {
      abort();
      setStreaming(false);
      setStatusLine(null);
      try {
        const r = await api<ConversationDetailResponse>(`/assistant/conversations/${encodeURIComponent(id)}`);
        convRef.current = r.conversation.id;
        setConversationId(r.conversation.id);
        setMessages(r.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, status: 'done', trips: [], action: m.action ?? null, suggestions: m.suggestions })));
        return true;
      } catch {
        return false;
      }
    },
    [abort],
  );

  /** Applies a new state to the action card with this id. */
  const patchAction = useCallback((actionId: string, patch: Partial<AssistantAction>) => {
    setMessages((all) =>
      all.map((m) => (m.action?.id === actionId ? { ...m, action: { ...m.action, ...patch } as AssistantAction } : m)),
    );
  }, []);

  /** Switches sourcing mode: the old card is marked replaced, the reply and new card are appended. Throws on failure. */
  const switchAction = useCallback(
    async (actionId: string, mode: 'BROADCAST' | 'CONTRACT') => {
      const r = await api<{ action: AssistantAction; message: string }>(`/assistant/actions/${encodeURIComponent(actionId)}/switch`, {
        method: 'POST',
        json: { mode },
      });
      setMessages((all) => [
        ...all.map((m) =>
          m.action?.id === actionId ? { ...m, action: { ...m.action, status: 'CANCELLED', superseded: true } as AssistantAction } : m,
        ),
        { id: localId('a'), role: 'assistant', content: r.message, status: 'done', trips: [], action: r.action },
      ]);
    },
    [],
  );

  /** Reloads the stored state of cards after a 409 "already done". */
  const refreshActions = useCallback(async () => {
    const id = convRef.current;
    if (!id) return;
    try {
      const r = await api<ConversationDetailResponse>(`/assistant/conversations/${encodeURIComponent(id)}`);
      for (const m of r.messages) if (m.action) patchAction(m.action.id, m.action);
    } catch {
      /* the card keeps its error and retry */
    }
  }, [patchAction]);

  return {
    patchAction,
    switchAction,
    refreshActions,
    messages,
    conversationId,
    streaming,
    statusLine,
    history,
    historyError,
    failedText,
    send,
    stop: abort,
    retry,
    newChat,
    loadHistory,
    openConversation,
  };
}
