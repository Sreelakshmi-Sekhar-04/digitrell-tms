'use client';

import { Fragment, type ReactNode, type Ref } from 'react';
import { TRIP_STATUS_UI } from '@/components/ui/Chip';
import { optionClass } from '@/constants/assistant.styles';
import { chatTitle } from '@/utils/assistant-chats.utils';
import { dayDivider, type MessageGroup } from '@/utils/assistant-groups.utils';
import type { ChatMessage } from '@/types/assistant.types';
import { Pill, TONE_CLASS } from './ShipmentChatList';

/** The bar over one open chat: Back, the shipment number, route and status, and its documents. */
export function ShipmentChatHeader({ group, onBack, onDocs }: { group: MessageGroup; onBack: () => void; onDocs?: (ref: { id?: string; number?: string }) => void }) {
  const { general, meta } = group;
  const status = meta.status ? TRIP_STATUS_UI[meta.status] : null;
  return (
    <div data-testid="assistant-chat-header" className="flex min-h-[44px] shrink-0 items-center gap-1.5 border-b border-line bg-white px-1.5 py-1">
      <button
        type="button"
        onClick={onBack}
        data-testid="assistant-chat-back"
        aria-label="Back to all chats"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-brand-dark hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
      </button>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[13px] leading-snug text-ink">
          <span className="font-bold">{chatTitle(group)}</span>
          {meta.route && <span className="font-normal text-ink-soft"> · {meta.route}</span>}
        </h3>
        {meta.status && <Pill className={TONE_CLASS[status?.tone ?? 'neutral']!}>{status?.label ?? meta.status}</Pill>}
      </div>
      {onDocs && !general && (meta.id || meta.number) && (
        <button type="button" data-testid="assistant-group-docs" onClick={() => onDocs({ id: meta.id ?? undefined, number: meta.number ?? undefined })} className={`shrink-0 ${optionClass(false)}`}>
          Documents
        </button>
      )}
    </div>
  );
}

interface MessagesProps {
  group: MessageGroup;
  listRef: Ref<HTMLUListElement>;
  /** Renders one message exactly as the timeline does (MessageBubble, cards, buttons). */
  renderMessage: (m: ChatMessage, prev: ChatMessage | undefined) => ReactNode;
}

/** Only this chat's messages, with a divider where the day changes (India time). */
export function ShipmentChatMessages({ group, listRef, renderMessage }: MessagesProps) {
  return (
    <>
      {group.messages.length === 0 && (
        <p role="status" className="px-1 py-8 text-center text-xs text-ink-muted">
          Nothing here yet.
        </p>
      )}
      <ul ref={listRef} aria-live="polite" aria-label={`${chatTitle(group)} messages`} data-testid="assistant-chat-messages" className="flex flex-col">
        {group.messages.map((m, i) => {
          const divider = dayDivider(group.messages[i - 1]?.at, m.at);
          return (
            <Fragment key={m.id}>
              {divider && (
                <li role="separator" aria-label={divider} data-testid="assistant-group-divider" className="my-2 flex justify-center">
                  <span className="text-[11.5px] font-medium leading-snug text-ink-muted">{divider}</span>
                </li>
              )}
              {renderMessage(m, group.messages[i - 1])}
            </Fragment>
          );
        })}
      </ul>
    </>
  );
}
