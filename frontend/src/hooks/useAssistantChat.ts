'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, apiStream } from '@/lib/api';
import { parseSse } from '@/utils/sse.utils';
import { streamChatError, toChatError } from '@/utils/assistant.utils';
import type {
  AssistantAction,
  AssistantConversation,
  AttachmentRef,
  ChatError,
  ChatMessage,
  ConversationDetailResponse,
  ConversationListResponse,
  TripRef,
} from '@/types/assistant.types';

/** What a send did: skipped (empty text or a reply still streaming), or sent, with the error its reply ended in. */
export interface SendResult {
  sent: boolean;
  replyId?: string;
  error?: ChatError;
}

let seq = 0;
export const localId = (p: string) => `${p}-${Date.now()}-${++seq}`;

/** Messages, streaming state, history and abort for the shipper chat assistant. */
export function useAssistantChat(carrier = false) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [history, setHistory] = useState<AssistantConversation[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const convRef = useRef<string | null>(null);
  // Bumped by New chat and by opening a past chat: anything that started before it belongs to the old conversation.
  const epochRef = useRef(0);
  const [epoch, setEpoch] = useState(0);
  const bump = useCallback(() => {
    epochRef.current += 1;
    setEpoch(epochRef.current);
    return epochRef.current;
  }, []);

  const patchLast = useCallback((id: string, patch: (m: ChatMessage) => Partial<ChatMessage>) => {
    setMessages((all) => all.map((m) => (m.id === id ? { ...m, ...patch(m) } : m)));
  }, []);

  const abort = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => abort, [abort]);

  const send = useCallback(
    async (raw: string, files: AttachmentRef[] = [], source?: 'voice', opts?: { hidden?: boolean }): Promise<SendResult> => {
      const text = raw.trim();
      if ((!text && files.length === 0) || abortRef.current) return { sent: false };
      const ac = new AbortController();
      abortRef.current = ac;
      const replyId = localId('a');
      setMessages((all) => [
        ...all,
        { id: localId('u'), role: 'user', content: text, status: 'done', trips: [], attachments: files, at: new Date().toISOString(), ...(source ? { source } : {}), ...(opts?.hidden ? { hidden: true } : {}) },
        { id: replyId, role: 'assistant', content: '', status: 'streaming', trips: [], at: new Date().toISOString() },
      ]);
      setStreaming(true);
      setStatusLine(null);
      let finished = false;
      let failed: ChatError | undefined;
      const fail = (error: ChatError) => {
        failed = error;
        patchLast(replyId, () => ({ status: 'error', error }));
      };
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
            // New chat or another chat was opened while this reply streamed: it must not touch the new conversation.
            if (ac.signal.aborted) break;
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
              patchLast(replyId, () => ({ content: ev.data.reply, trips: ev.data.trips ?? [], ...(ev.data.action ? { action: ev.data.action } : {}), suggestions: ev.data.suggestions, form: ev.data.form, ...(ev.data.tripId !== undefined ? { tripId: ev.data.tripId } : {}), ...(ev.data.trip ? { trip: ev.data.trip } : {}), status: 'done' }));
            } else if (ev.event === 'error') {
              finished = true;
              fail(streamChatError(ev.data.code));
            }
          }
        }
        if (!finished) fail(toChatError(null));
      } catch (e) {
        if (ac.signal.aborted) patchLast(replyId, (m) => ({ status: 'stopped', content: m.content }));
        else fail(toChatError(e));
      } finally {
        // A newer send owns the state; only reset when nothing newer is running.
        if (abortRef.current === ac || abortRef.current === null) {
          abortRef.current = null;
          setStreaming(false);
          setStatusLine(null);
        }
      }
      return { sent: true, replyId, error: failed };
    },
    [patchLast],
  );

  /** Drops the failed exchange and sends the same text again. */
  const retry = useCallback(() => {
    if (abortRef.current) return;
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setMessages((all) => all.slice(0, all.length - 2));
    void send(lastUser.content, lastUser.attachments ?? [], lastUser.source, lastUser.hidden ? { hidden: true } : undefined);
  }, [messages, send]);

  /** Text of the last user message when the exchange after it failed (to put back in the composer). */
  const failedText = (() => {
    const last = messages[messages.length - 1];
    const prev = messages[messages.length - 2];
    return last?.status === 'error' && prev?.role === 'user' && !prev.hidden ? prev.content : null;
  })();

  const newChat = useCallback(() => {
    bump();
    abort();
    convRef.current = null;
    setConversationId(null);
    setMessages([]);
    setStreaming(false);
    setStatusLine(null);
  }, [abort, bump]);

  const loadHistory = useCallback(async () => {
    setHistoryError(false);
    try {
      const r = await api<ConversationListResponse>('/assistant/conversations');
      setHistory(r.conversations);
    } catch {
      setHistoryError(true);
    }
  }, []);

  /**
   * Opens a past chat. Resolves true when opened, false on failure, and null when a newer New chat or open replaced
   * this one while it loaded (the last request wins; nothing from this one is applied).
   */
  const openConversation = useCallback(
    async (id: string, decorate?: (loaded: ChatMessage[]) => ChatMessage[]): Promise<boolean | null> => {
      const mine = bump();
      abort();
      setStreaming(false);
      setStatusLine(null);
      try {
        const r = await api<ConversationDetailResponse>(`/assistant/conversations/${encodeURIComponent(id)}`);
        if (epochRef.current !== mine) return null;
        convRef.current = r.conversation.id;
        setConversationId(r.conversation.id);
        // The server does not store which shipments a reply named. A booking card knows its own, and the plain
        // "Booked SH-..." line the server adds after it names the same one, so both link to it.
        let booked: TripRef | null = null;
        const loaded: ChatMessage[] = r.messages.map((m) => {
          const tripId = m.action?.result?.tripId ?? m.action?.tripId;
          const tripNumber = m.action?.result?.tripNumber ?? m.action?.tripNumber;
          if (tripId && tripNumber)
            booked = { id: tripId, number: tripNumber, href: `${carrier ? '/carrier' : ''}/shipments/${encodeURIComponent(tripId)}` };
          const named: TripRef | null = booked && m.content.includes((booked as TripRef).number) ? booked : null;
          return { id: m.id, role: m.role, content: m.content, status: 'done', trips: named ? [named] : [], action: m.action ?? null, suggestions: m.suggestions, at: m.createdAt, ...(m.tripId !== undefined ? { tripId: m.tripId } : {}), ...(m.trip ? { trip: m.trip } : {}) };
        });
        setMessages(decorate ? decorate(loaded) : loaded);
        return true;
      } catch {
        return epochRef.current === mine ? false : null;
      }
    },
    [abort, bump, carrier],
  );

  /** Puts back a chat saved before a page refresh: its messages and the conversation it continues. */
  const restoreState = useCallback((items: ChatMessage[], id: string | null) => {
    convRef.current = id;
    setConversationId(id);
    setMessages(items);
  }, []);

  /** Adds messages made in the browser (guided steps) to the open chat. */
  const appendLocal = useCallback((items: ChatMessage[]) => setMessages((all) => [...all, ...items]), []);

  /** Updates one message by its id (a guided step that finished loading). */
  const patchMessage = useCallback(
    (id: string, patch: Partial<ChatMessage>) => patchLast(id, () => patch),
    [patchLast],
  );

  /** A guided booking opened a conversation on the server: later messages continue it. */
  const adoptConversation = useCallback((id: string) => {
    convRef.current = id;
    setConversationId(id);
  }, []);

  /** Applies a new state to the action card with this id. */
  const patchAction = useCallback((actionId: string, patch: Partial<AssistantAction>) => {
    setMessages((all) =>
      all.map((m) => (m.action?.id === actionId ? { ...m, action: { ...m.action, ...patch } as AssistantAction } : m)),
    );
  }, []);

  // A newer waiting card replaces an older one: the server cancels the older, so it stops offering Confirm here too.
  useEffect(() => {
    let newest = -1;
    messages.forEach((m, i) => {
      if (m.action?.status === 'PENDING') newest = i;
    });
    if (newest < 0 || !messages.some((m, i) => i < newest && m.action?.status === 'PENDING')) return;
    setMessages((all) =>
      all.map((m, i) => (i < newest && m.action?.status === 'PENDING' ? { ...m, action: { ...m.action!, status: 'CANCELLED' } } : m)),
    );
  }, [messages]);

  /** Switches sourcing mode: the old card is marked replaced, the reply and new card are appended. Throws on failure. */
  const switchAction = useCallback(async (actionId: string, mode: 'BROADCAST' | 'CONTRACT') => {
    const r = await api<{ action: AssistantAction; message: string }>(`/assistant/actions/${encodeURIComponent(actionId)}/switch`, {
      method: 'POST',
      json: { mode },
    });
    setMessages((all) => [
      ...all.map((m) => (m.action?.id === actionId ? { ...m, action: { ...m.action, status: 'CANCELLED', superseded: true } as AssistantAction } : m)),
      { id: localId('a'), role: 'assistant', content: r.message, status: 'done', trips: [], action: r.action, at: new Date().toISOString() },
    ]);
  }, []);

  /** Reloads the stored state of cards after a 409 "already done". */
  /** True when the card `actionId` was reloaded and is no longer waiting (its result is shown). */
  const refreshActions = useCallback(
    async (actionId?: string) => {
      const id = convRef.current;
      if (!id) return false;
      try {
        const r = await api<ConversationDetailResponse>(`/assistant/conversations/${encodeURIComponent(id)}`);
        let done = false;
        for (const m of r.messages)
          if (m.action) {
            patchAction(m.action.id, m.action);
            if (m.action.id === actionId && m.action.status !== 'PENDING') done = true;
          }
        return actionId ? done : true;
      } catch {
        return false; // the card keeps its error and retry
      }
    },
    [patchAction],
  );

  return {
    restoreState,
    appendLocal,
    patchMessage,
    adoptConversation,
    patchAction,
    switchAction,
    refreshActions,
    messages,
    epoch,
    epochRef,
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
