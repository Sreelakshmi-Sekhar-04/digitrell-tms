import { useEffect, useRef } from 'react';
import { ASSISTANT_STARTERS, CARRIER_ASSISTANT_STARTERS } from '@/constants/assistant.constants';
import { MessageBubble } from './MessageBubble';
import type { AssistantAction, ChatMessage } from '@/types/assistant.types';

interface Props {
  messages: ChatMessage[];
  statusLine: string | null;
  streaming: boolean;
  carrier?: boolean;
  onStarter: (q: string) => void;
  onRetry: () => void;
  onNavigate: () => void;
  onActionPatch: (id: string, patch: Partial<AssistantAction>) => void;
  onActionRefresh: () => void;
}

export function MessageList({ messages, statusLine, streaming, carrier = false, onStarter, onRetry, onNavigate, onActionPatch, onActionRefresh }: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, last?.content, statusLine]);

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col justify-center gap-4 px-5 py-6" data-testid="assistant-empty">
        <div>
          <h3 className="text-base font-bold">{carrier ? 'Ask about your loads' : 'Ask about your trips'}</h3>
          <p className="mt-1 text-[13px] text-ink-muted">
            {carrier
              ? 'I can look up loads, quotes and trips. I can assign a truck, mark a load delivered or attach a POD once you confirm.'
              : 'I can look up trips, approvals and quotes. I can book a truck or award a quote once you confirm the details.'}
          </p>
        </div>
        <ul className="flex flex-col gap-2">
          {(carrier ? CARRIER_ASSISTANT_STARTERS : ASSISTANT_STARTERS).map((q) => (
            <li key={q}>
              <button
                type="button"
                onClick={() => onStarter(q)}
                data-testid="assistant-starter"
                className="min-h-[44px] w-full rounded-btn border border-line-strong bg-white px-3.5 text-left text-sm font-medium hover:bg-brand-tint"
              >
                {q}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4">
      <ul aria-live="polite" aria-label="Conversation" data-testid="assistant-messages" className="flex flex-col gap-3">
        {messages.map((m, i) => (
          <MessageBubble
            key={m.id}
            message={m}
            statusLine={statusLine}
            canRetry={!streaming && i === messages.length - 1}
            onRetry={onRetry}
            onNavigate={onNavigate}
            onActionPatch={onActionPatch}
            onActionRefresh={onActionRefresh}
          />
        ))}
      </ul>
      <div ref={endRef} />
    </div>
  );
}
