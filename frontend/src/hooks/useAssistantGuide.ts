'use client';

import { useCallback, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { localId, type useAssistantChat } from '@/hooks/useAssistantChat';
import { BOOK_FALLBACK, MENU_NAV, missingRoute, pendingLabel, runGuideIntent } from '@/utils/assistant-guide.utils';
import { toChatError } from '@/utils/assistant.utils';
import type { AssistantAction, AssistantForm, ChatMessage, GuideIntent } from '@/types/assistant.types';

type Chat = ReturnType<typeof useAssistantChat>;

interface GuidedBookingRes {
  conversationId: string;
  reply: string;
  action?: AssistantAction;
  form?: AssistantForm;
  error?: string;
  fields?: Record<string, string>;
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
export function useAssistantGuide(chat: Chat) {
  const [busy, setBusy] = useState(false);

  const fill = useCallback(
    async (replyId: string, intent: GuideIntent) => {
      setBusy(true);
      try {
        const r = await runGuideIntent(intent);
        chat.patchMessage(replyId, {
          status: 'done',
          content: r.content,
          guide: r.guide,
          form: r.form,
          pendingLabel: undefined,
        });
      } catch (e) {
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
        setBusy(false);
      }
    },
    [chat],
  );

  /** Runs a step; `said` is what the user's bubble shows (the option's label, or what they typed). */
  const run = useCallback(
    async (intent: GuideIntent, said: string) => {
      if (busy || chat.streaming) return;
      if (intent.kind === 'ask') {
        await chat.send(intent.text);
        return;
      }
      const reply = pending(pendingLabel(intent));
      chat.appendLocal([userMsg(said), reply]);
      await fill(reply.id, intent);
    },
    [busy, chat, fill],
  );

  /** Retry on a failed step: the same message loads again. */
  const retry = useCallback(
    (messageId: string, intent: GuideIntent) => {
      if (busy) return;
      chat.patchMessage(messageId, { status: 'streaming', error: undefined, pendingLabel: pendingLabel(intent) });
      void fill(messageId, intent);
    },
    [busy, chat, fill],
  );

  /** The chat's Book a shipment form: prepared by the server with the booking's own rules; nothing is booked yet. */
  const submitBooking = useCallback(
    async (lines: string, values: Record<string, string>) => {
      if (busy || chat.streaming) return;
      const reply = pending('Preparing the booking summary…');
      chat.appendLocal([userMsg(lines), reply]);
      setBusy(true);
      const change = { label: 'Change details', intent: { kind: 'book', prefill: values } } as const;
      try {
        const r = await api<GuidedBookingRes>('/assistant/guide/booking', {
          method: 'POST',
          json: { values, ...(chat.conversationId ? { conversationId: chat.conversationId } : {}) },
        });
        chat.adoptConversation(r.conversationId);
        if (r.action) {
          chat.patchMessage(reply.id, {
            status: 'done',
            pendingLabel: undefined,
            content: r.reply,
            action: r.action,
            guide: { nav: [change, MENU_NAV] },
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
            guide: { options: [change], nav: [MENU_NAV] },
          });
        }
      } catch (e) {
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
          guide: { options: [change], nav: [MENU_NAV] },
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, chat],
  );

  return { busy, run, retry, submitBooking };
}
