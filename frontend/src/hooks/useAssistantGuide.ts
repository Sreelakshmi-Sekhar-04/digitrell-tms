'use client';

import { useCallback, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { localId, type useAssistantChat } from '@/hooks/useAssistantChat';
import {
  BOOK_FALLBACK,
  MENU_NAV,
  missingRoute,
  pendingLabel,
  runGuideIntent,
  type GuideEnv,
} from '@/utils/assistant-guide.utils';
import { actionArgs } from '@/utils/assistant-guide.carrier';
import { toChatError } from '@/utils/assistant.utils';
import { runAsChat } from '@/lib/dataSync';
import type {
  AssistantAction,
  AssistantForm,
  ChatMessage,
  GuideAction,
  GuideIntent,
  GuideOption,
} from '@/types/assistant.types';

type Chat = ReturnType<typeof useAssistantChat>;

interface GuidedBookingRes {
  conversationId: string;
  reply: string;
  action?: AssistantAction;
  form?: AssistantForm;
  error?: string;
  fields?: Record<string, string>;
  /** No carrier is free that day: the nearest days on which one is. */
  freeDays?: { date: string; label: string }[];
  /** One-step booking: all the answers of the card, and which ones the server suggested. */
  values?: Record<string, string>;
  suggested?: string[];
}

/** How a one-step booking ended. */
export type QuickResult =
  | { kind: 'card'; action: AssistantAction; reply: string; values: Record<string, string>; suggested: string[] }
  | { kind: 'refused'; fields: Record<string, string>; error: string; freeDays?: { date: string; label: string }[] }
  | { kind: 'stale' };

interface GuidedActionRes {
  conversationId: string;
  reply: string;
  action?: AssistantAction;
  error?: string;
  fields?: Record<string, string>;
  options?: string[];
}

/** How a prepared request ended, so the conversation can carry on (the message itself is already updated). */
export type PrepareResult =
  | { kind: 'card' }
  /** The server wants the carriers again. */
  | { kind: 'form' }
  /** The server refused some answers: its words by field key. */
  | { kind: 'refused'; fields: Record<string, string>; error: string }
  | { kind: 'failed'; message: string }
  /** The API has no guided booking route (an older server). */
  | { kind: 'missing' }
  /** New chat or another chat was opened meanwhile: nothing was applied. */
  | { kind: 'stale' };

export const userMsg = (content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: localId('u'),
  role: 'user',
  content,
  status: 'done',
  trips: [],
  at: new Date().toISOString(),
  ...extra,
});
const pending = (label: string): ChatMessage => ({
  id: localId('g'),
  role: 'assistant',
  content: '',
  status: 'streaming',
  trips: [],
  pendingLabel: label,
  at: new Date().toISOString(),
});

/**
 * The click-first side of the chat: each option the user taps runs one guided step (see assistant-guide.utils)
 * and adds the user's choice and the reply to the same conversation. "Ask" options go to the AI as text.
 * The conversation engine (useAssistantTalk) prepares bookings and carrier actions through submitBooking and submitAction.
 */
export function useAssistantGuide(chat: Chat, env?: GuideEnv) {
  // Busy belongs to one conversation: New chat or opening another chat ends it at once, whatever is still loading.
  // The ref closes the gap between two clicks in the same tick (state is stale until the next render).
  type Running = { epoch: number; dropped: () => boolean };
  const [running, setRunning] = useState<Running | null>(null);
  const busyRef = useRef<Running | null>(null);
  const { epochRef } = chat;
  const busy = !!running && running.epoch === chat.epoch && !running.dropped();
  const begin = useCallback(() => {
    const now = busyRef.current;
    if (now && now.epoch === epochRef.current && !now.dropped()) return null;
    busyRef.current = { epoch: epochRef.current, dropped: chat.ticket() };
    setRunning(busyRef.current);
    return epochRef.current;
  }, [epochRef, chat.ticket]);
  /** A dropped step ends nothing: the step running now is not its own. */
  const end = useCallback((mine: number, dropped?: () => boolean) => {
    if (dropped?.()) return;
    if (busyRef.current?.epoch === mine) busyRef.current = null;
    setRunning((r) => (r?.epoch === mine ? null : r));
  }, []);

  /**
   * Carrier: a tapped action (or an action form's answers) prepared by the server's own action as a card. A role
   * the action does not allow is refused by the server (403) and shown as its message; nothing is stored.
   */
  const prepareAction = useCallback(
    async (replyId: string, action: GuideAction, said: string, mine: number, attachmentIds: string[] = []): Promise<PrepareResult> => {
      const again: GuideOption = { label: 'Main menu', intent: { kind: 'menu' } };
      // Back to the shipment, to see its new state and the next step once this card is confirmed.
      const number = typeof action.args.number === 'string' ? action.args.number : '';
      const nav: GuideOption[] = number
        ? [{ label: `← ${number}`, intent: { kind: 'cSearch', q: number } }, again]
        : [again];
      const askedIn = chat.genRef.current;
      const dropped = chat.ticket();
      try {
        const r = await api<GuidedActionRes>('/assistant/guide/action', {
          method: 'POST',
          json: {
            kind: action.kind,
            args: action.args,
            said,
            ...(attachmentIds.length ? { attachmentIds } : {}),
            ...(chat.conversationId ? { conversationId: chat.conversationId } : {}),
            ...chat.scopeBody(),
          },
        });
        if (epochRef.current !== mine || dropped()) return { kind: 'stale' }; // New chat or another chat was opened meanwhile
        chat.adoptConversation(r.conversationId, askedIn);
        // A late arrival time: the server's text is written for the model, and its fields are named as the API's.
        if (action.kind === 'ADD_TRIP_EVENT' && !r.action && r.fields) {
          const { category, note, reasonCategory, ...rest } = r.fields;
          const late = (category ?? reasonCategory) && 'That is later than planned.';
          if (late || note) {
            const fields: Record<string, string> = { ...(late ? { reasonCategory: late } : {}), ...(note ? { reasonNote: note } : {}), ...rest };
            const error = late ? 'Nothing is sent yet.' : note!;
            chat.patchMessage(replyId, { status: 'done', pendingLabel: undefined, content: error, guide: { nav } });
            return { kind: 'refused', fields, error };
          }
        }
        const detail = r.fields ? Object.values(r.fields).filter((m) => !r.error?.includes(m)) : [];
        chat.patchMessage(replyId, {
          status: 'done',
          pendingLabel: undefined,
          content: [r.reply, ...detail, ...(r.options?.length ? [`Options: ${r.options.join(', ')}`] : [])].join('\n'),
          action: r.action,
          guide: { nav },
        });
        return r.action ? { kind: 'card' } : { kind: 'refused', fields: r.fields ?? {}, error: r.error ?? r.reply };
      } catch (e) {
        if (epochRef.current !== mine || dropped()) return { kind: 'stale' };
        const message =
          e instanceof ApiError && e.status < 500 && e.body.message ? e.body.message : toChatError(e).message;
        chat.patchMessage(replyId, {
          status: 'done',
          pendingLabel: undefined,
          content: `I couldn't prepare that. ${message}`,
          guide: { nav },
        });
        return { kind: 'failed', message };
      }
    },
    [chat, epochRef],
  );

  const fill = useCallback(
    async (replyId: string, intent: GuideIntent, mine: number) => {
      const dropped = chat.ticket();
      try {
        if (intent.kind === 'cPrepare') {
          await prepareAction(replyId, intent.action, intent.label, mine);
          return;
        }
        const r = await runAsChat(() => runGuideIntent(intent, env));
        if (epochRef.current !== mine || dropped()) return; // another chat is open now
        chat.patchMessage(replyId, {
          status: 'done',
          content: r.content,
          guide: r.guide,
          form: r.form,
          ...(r.tripId ? { tripId: r.tripId, trip: r.trip } : {}),
          pendingLabel: undefined,
          // The assign step waits for its own answer: a tap on another message must not switch it off.
          ...(r.guide?.options?.some((o) => o.intent.kind === 'nAssign') ? { keepLive: true } : {}),
        });
      } catch (e) {
        if (epochRef.current !== mine || dropped()) return;
        const err = toChatError(e);
        chat.patchMessage(replyId, {
          status: 'error',
          pendingLabel: undefined,
          retryIntent: intent,
          error: {
            ...err,
            message: err.code === 'NETWORK' ? err.message : "I couldn't load that just now.",
            retryable: true,
          },
        });
      } finally {
        end(mine, dropped);
      }
    },
    [chat, env, prepareAction, epochRef, end],
  );

  /** Runs a step; `said` is what the user's bubble shows (the option's label, or what they typed). */
  const run = useCallback(
    async (intent: GuideIntent, said: string, source?: 'voice') => {
      if (chat.streaming) return;
      if (intent.kind === 'ask') {
        await chat.send(intent.text);
        return;
      }
      const mine = begin();
      if (mine === null) return;
      const reply = pending(pendingLabel(intent));
      chat.appendLocal([userMsg(said, source ? { source } : {}), reply]);
      await fill(reply.id, intent, mine);
    },
    [chat, begin, fill],
  );

  /** Retry on a failed step: the same message loads again. */
  const retry = useCallback(
    (messageId: string, intent: GuideIntent) => {
      const mine = begin();
      if (mine === null) return;
      chat.patchMessage(messageId, { status: 'streaming', error: undefined, pendingLabel: pendingLabel(intent) });
      void fill(messageId, intent, mine);
    },
    [chat, begin, fill],
  );

  /**
   * The booking's answers prepared by the server with the booking's own rules; nothing is booked yet. The reply message
   * shows the card (or the server's words); the conversation decides what to ask next from the result.
   */
  const submitBooking = useCallback(
    async (
      sent: Record<string, string>,
      change: GuideIntent,
      mine: number,
      opts: { replaceId?: string; lead?: string } = {},
    ): Promise<PrepareResult> => {
      // An edit made in the summary card: the new summary takes the old one's place.
      const reply = opts.replaceId ? { id: opts.replaceId } : pending('Putting your booking together…');
      if (opts.replaceId)
        chat.patchMessage(opts.replaceId, { status: 'streaming', pendingLabel: 'Updating your booking…', content: '', action: undefined, hidden: false });
      else chat.appendLocal([reply as ChatMessage]);
      const askedIn = chat.genRef.current;
      const dropped = chat.ticket();
      try {
        const r = await api<GuidedBookingRes>('/assistant/guide/booking', {
          method: 'POST',
          json: { values: sent, ...(chat.conversationId ? { conversationId: chat.conversationId } : {}), ...chat.scopeBody() },
        });
        if (epochRef.current !== mine || dropped()) return { kind: 'stale' }; // New chat or another chat was opened meanwhile
        chat.adoptConversation(r.conversationId, askedIn);
        if (r.action) {
          chat.patchMessage(reply.id, { status: 'done', pendingLabel: undefined, content: [opts.lead, r.reply].filter(Boolean).join(' '), action: r.action, changeIntent: change });
          return { kind: 'card' };
        }
        if (r.form) {
          chat.patchMessage(reply.id, { status: 'done', pendingLabel: undefined, content: 'One more thing before I can put it together.' });
          return { kind: 'form' };
        }
        chat.patchMessage(reply.id, { status: 'done', pendingLabel: undefined, content: r.reply });
        return { kind: 'refused', fields: r.fields ?? {}, error: r.error ?? r.reply };
      } catch (e) {
        if (epochRef.current !== mine || dropped()) return { kind: 'stale' };
        if (missingRoute(e)) {
          // The API has no guided booking route (older server): the assistant or the page can still book.
          chat.patchMessage(reply.id, { status: 'done', pendingLabel: undefined, content: BOOK_FALLBACK.content, guide: BOOK_FALLBACK.guide });
          return { kind: 'missing' };
        }
        const message =
          e instanceof ApiError && e.status < 500 && e.body.message ? e.body.message : toChatError(e).message;
        const fields = e instanceof ApiError && e.status < 500 ? e.body.fields : undefined;
        chat.patchMessage(reply.id, {
          status: 'done',
          pendingLabel: undefined,
          content: `I couldn't put the booking together. ${message}`,
        });
        return fields && Object.keys(fields).length ? { kind: 'refused', fields, error: message } : { kind: 'failed', message };
      }
    },
    [chat, epochRef],
  );

  /** The one-step booking's answers prepared by the server, which suggests the rest. Shows nothing itself; nothing is booked yet. */
  const quickBooking = useCallback(
    async (values: Record<string, string>, mine: number, autoFilled: string[] = []): Promise<QuickResult> => {
      const askedIn = chat.genRef.current;
      const dropped = chat.ticket();
      try {
        const r = await api<GuidedBookingRes>('/assistant/guide/booking', {
          method: 'POST',
          json: { quick: true, values, ...(autoFilled.length ? { autoFilled } : {}), ...(chat.conversationId ? { conversationId: chat.conversationId } : {}), ...chat.scopeBody() },
        });
        if (epochRef.current !== mine || dropped()) return { kind: 'stale' };
        chat.adoptConversation(r.conversationId, askedIn);
        if (r.action) return { kind: 'card', action: r.action, reply: r.reply, values: r.values ?? values, suggested: r.suggested ?? [] };
        return { kind: 'refused', fields: r.fields ?? {}, error: r.error ?? r.reply, ...(r.freeDays ? { freeDays: r.freeDays } : {}) };
      } catch (e) {
        if (epochRef.current !== mine || dropped()) return { kind: 'stale' };
        const known = e instanceof ApiError && e.status < 500;
        return { kind: 'refused', fields: (known && e.body.fields) || {}, error: known && e.body.message ? e.body.message : toChatError(e).message };
      }
    },
    [chat, epochRef],
  );

  /** A carrier action's answers (reason, ETA, units, LR number...) prepared as a card. */
  const submitAction = useCallback(
    async (action: GuideAction, values: Record<string, string>, mine: number, attachmentIds: string[] = []): Promise<PrepareResult> => {
      const reply = pending('Checking it with the app’s rules…');
      chat.appendLocal([reply]);
      const said = Object.values(values).filter(Boolean).join(', ');
      return prepareAction(reply.id, { ...action, args: actionArgs(action, values) }, said || action.kind, mine, attachmentIds);
    },
    [chat, prepareAction],
  );

  return { busy, run, retry, quickBooking, submitBooking, submitAction, claim: begin, release: end };
}

export { MENU_NAV };
