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
}

interface GuidedActionRes {
  conversationId: string;
  reply: string;
  action?: AssistantAction;
  error?: string;
  fields?: Record<string, string>;
  options?: string[];
}

const userMsg = (content: string): ChatMessage => ({
  id: localId('u'),
  role: 'user',
  content,
  status: 'done',
  trips: [],
});
const pending = (label: string): ChatMessage => ({
  id: localId('g'),
  role: 'assistant',
  content: '',
  status: 'streaming',
  trips: [],
  pendingLabel: label,
});

/**
 * The click-first side of the chat: each option the user taps runs one guided step (see assistant-guide.utils)
 * and adds the user's choice and the reply to the same conversation. "Ask" options go to the AI as text.
 */
export function useAssistantGuide(chat: Chat, env?: GuideEnv) {
  // Busy belongs to one conversation: New chat or opening another chat ends it at once, whatever is still loading.
  // The ref closes the gap between two clicks in the same tick (state is stale until the next render).
  const [busyEpoch, setBusyEpoch] = useState<number | null>(null);
  const busyRef = useRef<number | null>(null);
  const { epochRef } = chat;
  const busy = busyEpoch === chat.epoch;
  const begin = useCallback(() => {
    if (busyRef.current === epochRef.current) return null;
    busyRef.current = epochRef.current;
    setBusyEpoch(epochRef.current);
    return epochRef.current;
  }, [epochRef]);
  const end = useCallback((mine: number) => {
    if (busyRef.current === mine) busyRef.current = null;
    setBusyEpoch((b) => (b === mine ? null : b));
  }, []);

  /**
   * Carrier: a tapped action (or a small form's answers) prepared by the server's own action as a card. A role
   * the action does not allow is refused by the server (403) and shown as its message; nothing is stored.
   */
  const prepareAction = useCallback(
    async (replyId: string, action: GuideAction, said: string, mine: number, attachmentIds: string[] = []) => {
      const again: GuideOption = { label: 'Main menu', intent: { kind: 'menu' } };
      // Back to the shipment, to see its new state and the next step once this card is confirmed.
      const number = typeof action.args.number === 'string' ? action.args.number : '';
      const nav: GuideOption[] = number
        ? [{ label: `← ${number}`, intent: { kind: 'cSearch', q: number } }, again]
        : [again];
      try {
        const r = await api<GuidedActionRes>('/assistant/guide/action', {
          method: 'POST',
          json: {
            kind: action.kind,
            args: action.args,
            said,
            ...(attachmentIds.length ? { attachmentIds } : {}),
            ...(chat.conversationId ? { conversationId: chat.conversationId } : {}),
          },
        });
        if (epochRef.current !== mine) return; // New chat or another chat was opened meanwhile
        chat.adoptConversation(r.conversationId);
        const detail = r.fields ? Object.values(r.fields).filter((m) => !r.error?.includes(m)) : [];
        chat.patchMessage(replyId, {
          status: 'done',
          pendingLabel: undefined,
          content: [r.reply, ...detail, ...(r.options?.length ? [`Options: ${r.options.join(', ')}`] : [])].join('\n'),
          action: r.action,
          guide: { nav },
        });
      } catch (e) {
        if (epochRef.current !== mine) return;
        const message =
          e instanceof ApiError && e.status < 500 && e.body.message ? e.body.message : toChatError(e).message;
        chat.patchMessage(replyId, {
          status: 'done',
          pendingLabel: undefined,
          content: `That could not be prepared. ${message}`,
          guide: { nav },
        });
      }
    },
    [chat, epochRef],
  );

  const fill = useCallback(
    async (replyId: string, intent: GuideIntent, mine: number) => {
      try {
        if (intent.kind === 'cPrepare') {
          await prepareAction(replyId, intent.action, intent.label, mine);
          return;
        }
        const r = await runGuideIntent(intent, env);
        if (epochRef.current !== mine) return; // another chat is open now
        chat.patchMessage(replyId, {
          status: 'done',
          content: r.content,
          guide: r.guide,
          form: r.form,
          pendingLabel: undefined,
        });
      } catch (e) {
        if (epochRef.current !== mine) return;
        const err = toChatError(e);
        chat.patchMessage(replyId, {
          status: 'error',
          pendingLabel: undefined,
          retryIntent: intent,
          error: {
            ...err,
            message: err.code === 'NETWORK' ? err.message : 'That could not be loaded just now.',
            retryable: true,
          },
        });
      } finally {
        end(mine);
      }
    },
    [chat, env, prepareAction, epochRef, end],
  );

  /** Runs a step; `said` is what the user's bubble shows (the option's label, or what they typed). */
  const run = useCallback(
    async (intent: GuideIntent, said: string) => {
      if (chat.streaming) return;
      if (intent.kind === 'ask') {
        await chat.send(intent.text);
        return;
      }
      const mine = begin();
      if (mine === null) return;
      const reply = pending(pendingLabel(intent));
      chat.appendLocal([userMsg(said), reply]);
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

  /** The chat's Book a shipment form: prepared by the server with the booking's own rules; nothing is booked yet. */
  const submitBooking = useCallback(
    async (lines: string, values: Record<string, string>) => {
      if (chat.streaming) return;
      const mine = begin();
      if (mine === null) return;
      const reply = pending('Preparing the booking summary…');
      chat.appendLocal([userMsg(lines), reply]);
      const change: GuideIntent = { kind: 'book', prefill: values };
      const changeOpt = { label: 'Change details', intent: change } as const;
      try {
        const r = await api<GuidedBookingRes>('/assistant/guide/booking', {
          method: 'POST',
          json: { values, ...(chat.conversationId ? { conversationId: chat.conversationId } : {}) },
        });
        if (epochRef.current !== mine) return; // New chat or another chat was opened meanwhile: not this conversation
        chat.adoptConversation(r.conversationId);
        if (r.action) {
          // What to offer under the card follows its state (see actionNext), so it is not stored here.
          chat.patchMessage(reply.id, {
            status: 'done',
            pendingLabel: undefined,
            content: r.reply,
            action: r.action,
            changeIntent: change,
          });
        } else if (r.form) {
          chat.patchMessage(reply.id, {
            status: 'done',
            pendingLabel: undefined,
            content: r.reply,
            form: { ...r.form, guided: 'booking' },
          });
        } else {
          const detail = r.fields ? Object.values(r.fields).filter((m) => !r.error?.includes(m)) : [];
          chat.patchMessage(reply.id, {
            status: 'done',
            pendingLabel: undefined,
            content: [r.reply, ...detail].join('\n'),
            guide: { options: [changeOpt], nav: [MENU_NAV] },
          });
        }
      } catch (e) {
        if (epochRef.current !== mine) return;
        if (missingRoute(e)) {
          // The API has no guided booking route (older server): the assistant or the page can still book.
          chat.patchMessage(reply.id, { status: 'done', pendingLabel: undefined, ...BOOK_FALLBACK });
          return;
        }
        const message =
          e instanceof ApiError && e.status < 500 && e.body.message ? e.body.message : toChatError(e).message;
        chat.patchMessage(reply.id, {
          status: 'done',
          pendingLabel: undefined,
          content: `The booking summary could not be prepared. ${message}`,
          guide: { options: [changeOpt], nav: [MENU_NAV] },
        });
      } finally {
        end(mine);
      }
    },
    [chat, begin, end, epochRef],
  );

  /** A carrier action's small form (reason, ETA, units, LR number...): its answers prepared as a card. */
  const submitAction = useCallback(
    async (action: GuideAction, lines: string, values: Record<string, string>, attachmentIds: string[] = []) => {
      if (chat.streaming) return;
      const mine = begin();
      if (mine === null) return;
      const reply = pending('Checking it with the app’s rules…');
      chat.appendLocal([userMsg(lines || 'Continue'), reply]);
      try {
        await prepareAction(reply.id, { ...action, args: actionArgs(action, values) }, lines, mine, attachmentIds);
      } finally {
        end(mine);
      }
    },
    [chat, begin, end, prepareAction],
  );

  return { busy, run, retry, submitBooking, submitAction };
}
