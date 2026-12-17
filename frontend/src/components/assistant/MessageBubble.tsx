import type { MutableRefObject } from 'react';
import { Button } from '@/components/ui/Button';
import { MessageText } from './MessageText';
import { ActionCard } from './ActionCard';
import { AssistantForm } from './AssistantForm';
import type { AssistantAction, ChatMessage } from '@/types/assistant.types';

interface Props {
  message: ChatMessage;
  statusLine: string | null;
  canRetry: boolean;
  onRetry: () => void;
  onNavigate: () => void;
  onActionPatch: (id: string, patch: Partial<AssistantAction>) => void;
  onActionRefresh: () => void;
  onActionSwitch?: (id: string, mode: 'BROADCAST' | 'CONTRACT') => Promise<void>;
  /** Only passed for the latest message while no reply is loading; sends the filled form as a message. */
  onSubmitForm?: (text: string) => void;
  /** Registers the open form's answers reader (latest message only). */
  formAnswersRef?: MutableRefObject<(() => string) | null>;
  /** When the message was sent or received on this device (shown as HH:mm). */
  time?: Date;
  /** First message of a run from the same sender: gets the bubble tail and more space above. */
  first?: boolean;
  /** User messages: the reply has arrived (double tick); otherwise a single tick. */
  delivered?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const BUBBLE_SHADOW = 'shadow-[0_1px_1px_rgba(23,33,43,.14)]';

/** Three dots in an assistant bubble; they stand still for people who prefer reduced motion. */
function ChatTypingDots() {
  return (
    <span className="flex items-center gap-1" aria-hidden="true">
      {[0, 150, 300].map((d) => (
        <span
          key={d}
          className="h-2 w-2 animate-bounce rounded-full bg-ink-muted motion-reduce:animate-none"
          style={{ animationDelay: `${d}ms` }}
        />
      ))}
    </span>
  );
}

function Tail({ side }: { side: 'left' | 'right' }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute top-0 h-3 w-2 ${
        side === 'left'
          ? '-left-[7px] bg-chat-in [clip-path:polygon(100%_0,0_0,100%_100%)]'
          : '-right-[7px] bg-chat-out [clip-path:polygon(0_0,100%_0,0_100%)]'
      }`}
    />
  );
}

function Ticks({ delivered }: { delivered: boolean }) {
  return (
    <>
      <svg
        width="16"
        height="11"
        viewBox="0 0 18 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        data-testid="assistant-message-ticks"
        data-delivered={delivered}
        className={delivered ? 'text-chat-tick' : 'text-ink-muted'}
      >
        <path d="M1 6.5l3.5 3.5L11 2" />
        {delivered && <path d="M7 9.5l1 .8L15 2" />}
      </svg>
      <span className="sr-only">{delivered ? 'Delivered' : 'Sent'}</span>
    </>
  );
}

function Meta({ time, ticks }: { time?: Date; ticks?: boolean | null }) {
  if (!time) return null;
  return (
    <div className="-mb-0.5 mt-0.5 flex items-center justify-end gap-1 text-[11px] leading-none text-ink-muted">
      <time dateTime={time.toISOString()}>{hhmm(time)}</time>
      {ticks !== undefined && ticks !== null && <Ticks delivered={ticks} />}
    </div>
  );
}

/** One chat message in a messenger layout: the user's on the right (green), the assistant's on the left (white). */
export function MessageBubble({
  message: m,
  statusLine,
  canRetry,
  onRetry,
  onNavigate,
  onActionPatch,
  onActionRefresh,
  onActionSwitch,
  onSubmitForm,
  formAnswersRef,
  time,
  first = true,
  delivered = false,
}: Props) {
  const waiting = m.status === 'streaming' && m.content === '';
  // A voice answer to an open card: the chosen answers, then "Spoken: …".
  const spoken = (() => {
    if (m.source !== 'voice') return null;
    const at = m.content.lastIndexOf('\nSpoken: ');
    return at < 0 ? null : { answers: m.content.slice(0, at), said: m.content.slice(at + 9) };
  })();
  const gap = first ? 'mt-2.5 first:mt-0' : '';

  if (m.role === 'user')
    return (
      <li data-testid="assistant-message" data-role="user" data-status={m.status} className={`flex justify-end ${gap}`}>
        <div
          className={`relative min-w-0 max-w-[80%] rounded-lg bg-chat-out px-2.5 pb-1.5 pt-1.5 text-sm text-ink ${BUBBLE_SHADOW} ${first ? 'rounded-tr-none' : ''}`}
        >
          {first && <Tail side="right" />}
          <span className="sr-only">You said: </span>
          <p className="whitespace-pre-wrap break-words">
            {m.source === 'voice' && (
              <>
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  data-testid="assistant-message-voice"
                  className="mr-1.5 inline-block align-[-1px] text-ink-muted"
                >
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
                <span className="sr-only">(spoken) </span>
              </>
            )}
            {spoken ? spoken.said : m.content}
          </p>
          {spoken && spoken.answers && (
            <p data-testid="assistant-message-answers" className="mt-1.5 whitespace-pre-wrap break-words border-t border-ink/15 pt-1.5 text-[12px] text-ink-soft">
              {spoken.answers}
            </p>
          )}
          {m.attachments && m.attachments.length > 0 && (
            <ul aria-label="Attached files" className="mt-1.5 flex flex-wrap gap-1.5">
              {m.attachments.map((a) => (
                <li
                  key={a.id}
                  data-testid="assistant-message-attachment"
                  className="max-w-full truncate rounded-full bg-white/70 px-2.5 py-0.5 text-xs text-ink"
                >
                  {a.name}
                </li>
              ))}
            </ul>
          )}
          <Meta time={time} ticks={delivered} />
        </div>
      </li>
    );

  const showForm = m.status === 'done' && m.form && onSubmitForm;
  const showBubble = !!m.content || waiting || (m.status === 'streaming' && !!statusLine) || m.status === 'stopped' || (m.status === 'error' && !!m.error);
  // The tail sits on the first bubble of the run, whichever piece (text, card or form) comes first.
  const tailOnText = first && showBubble;
  const tailOnCard = first && !showBubble;

  return (
    <li data-testid="assistant-message" data-role={m.role} data-status={m.status} className={`flex flex-col items-start gap-1 text-sm leading-relaxed ${gap}`}>
      <span className="sr-only">Assistant said: </span>
      {showBubble && (
        <div className={`relative min-w-0 max-w-[80%] rounded-lg bg-chat-in px-2.5 pb-1.5 pt-1.5 text-ink ${BUBBLE_SHADOW} ${tailOnText ? 'rounded-tl-none' : ''}`}>
          {tailOnText && <Tail side="left" />}
          {m.content && <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} />}
          {waiting && (
            <div data-testid="assistant-status" role="status" className="flex items-center gap-2 py-0.5 text-[13px] text-ink-muted">
              <ChatTypingDots />
              <span>{statusLine || 'Typing…'}</span>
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
          {!waiting && <Meta time={time} />}
        </div>
      )}
      {m.action && <ActionCard action={m.action} onPatch={onActionPatch} onRefresh={onActionRefresh} onSwitch={onActionSwitch} onNavigate={onNavigate} tail={tailOnCard} time={time} />}
      {showForm && <AssistantForm key={m.form!.id} form={m.form} onSubmit={onSubmitForm!} answersRef={formAnswersRef} tail={tailOnCard && !m.action} />}
    </li>
  );
}
