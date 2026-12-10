import { Button } from '@/components/ui/Button';
import { AiBubble, TypingDots } from '@/components/dashboard/AiInsightParts';
import { MessageText } from './MessageText';
import { ActionCard } from './ActionCard';
import type { AssistantAction, ChatMessage } from '@/types/assistant.types';

interface Props {
  message: ChatMessage;
  statusLine: string | null;
  canRetry: boolean;
  onRetry: () => void;
  onNavigate: () => void;
  onActionPatch: (id: string, patch: Partial<AssistantAction>) => void;
  onActionRefresh: () => void;
}

/** One assistant chat message on the AI page: the user's on the right, the assistant's in an AI bubble. */
export function MessageBubble({
  message: m,
  statusLine,
  canRetry,
  onRetry,
  onNavigate,
  onActionPatch,
  onActionRefresh,
}: Props) {
  const waiting = m.status === 'streaming' && m.content === '';

  if (m.role === 'user')
    return (
      <li data-testid="assistant-message" data-role="user" data-status={m.status} className="flex justify-end">
        <div className="max-w-[80%] min-w-0 rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-white shadow-sm">
          <span className="sr-only">You said: </span>
          <p className="whitespace-pre-wrap break-words">{m.content}</p>
          {m.attachments && m.attachments.length > 0 && (
            <ul aria-label="Attached files" className="mt-1.5 flex flex-wrap gap-1.5">
              {m.attachments.map((a) => (
                <li
                  key={a.id}
                  data-testid="assistant-message-attachment"
                  className="max-w-full truncate rounded-full bg-white/20 px-2.5 py-0.5 text-xs"
                >
                  {a.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      </li>
    );

  return (
    <li data-testid="assistant-message" data-role={m.role} data-status={m.status}>
      <AiBubble>
        <div className="text-sm leading-relaxed">
          <span className="sr-only">Assistant said: </span>
          {m.content && <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} />}
          {m.action && (
            <ActionCard action={m.action} onPatch={onActionPatch} onRefresh={onActionRefresh} onNavigate={onNavigate} />
          )}
          {waiting && (
            <div data-testid="assistant-status" className="flex items-center gap-2 text-[13px] text-ink-muted">
              <TypingDots />
              {statusLine && <span>{statusLine}</span>}
            </div>
          )}
          {m.status === 'streaming' && !waiting && statusLine && (
            <p data-testid="assistant-status" className="mt-1.5 text-[13px] text-ink-muted">
              {statusLine}
            </p>
          )}
          {m.status === 'stopped' && <p className="mt-1.5 text-[13px] text-ink-muted">Stopped.</p>}
          {m.status === 'error' && m.error && (
            <div
              role="alert"
              data-testid="assistant-error"
              className="mt-1 rounded-btn bg-tone-danger-bg px-3 py-2 text-[13px] text-tone-danger"
            >
              <p>{m.error.message}</p>
              {m.error.retryable && canRetry && (
                <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry} data-testid="assistant-retry">
                  Retry
                </Button>
              )}
            </div>
          )}
        </div>
      </AiBubble>
    </li>
  );
}
