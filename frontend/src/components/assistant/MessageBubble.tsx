import type { MutableRefObject, ReactNode } from 'react';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { MessageText } from './MessageText';
import { ActionCard } from './ActionCard';
import { AssistantForm } from './AssistantForm';
import { SuggestionChips, pillClass } from './SuggestionChips';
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
  /** First message of a run from the same sender: gets the avatar and more space above. */
  first?: boolean;
  /** User messages: the reply has arrived (read out as "Delivered"). */
  delivered?: boolean;
  /** Latest message only: option buttons and reply suggestions live under it. */
  latest?: boolean;
  /** A reply is loading: the option buttons wait. */
  streaming?: boolean;
  onSuggest?: (text: string) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const CARD = 'min-w-0 max-w-full rounded-card border border-line bg-white px-3.5 py-3 text-[13.5px] leading-snug text-ink';

/** Three dots in an assistant card; they stand still for people who prefer reduced motion. */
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

function Avatar() {
  return (
    <span aria-hidden="true" className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-brand-tint">
      <Sparkle size={14} className="text-brand" />
    </span>
  );
}

/** Time outside and below the card, small and muted. */
function TimeLine({ time }: { time?: Date }) {
  if (!time) return null;
  return (
    <time dateTime={time.toISOString()} className="px-1 text-[11px] leading-none text-ink-muted">
      {hhmm(time)}
    </time>
  );
}

function UserBubble({ children, time }: { children: ReactNode; time?: Date }) {
  return (
    <div className="relative min-w-0 max-w-[80%] rounded-card rounded-br-sm bg-brand px-3 pb-1.5 pt-2 text-[13.5px] leading-snug text-white">
      {children}
      {time && (
        <div className="-mb-0.5 mt-0.5 flex justify-end text-[11px] leading-none text-white/85">
          <time dateTime={time.toISOString()}>{hhmm(time)}</time>
        </div>
      )}
    </div>
  );
}

/** One chat message: the user's on the right in teal, the assistant's on the left in a white card with a small avatar. */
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
  latest = false,
  streaming = false,
  onSuggest,
}: Props) {
  const waiting = m.status === 'streaming' && m.content === '';
  // A voice answer to an open card: the chosen answers, then "Spoken: …".
  const spoken = (() => {
    if (m.source !== 'voice') return null;
    const at = m.content.lastIndexOf('\nSpoken: ');
    return at < 0 ? null : { answers: m.content.slice(0, at), said: m.content.slice(at + 9) };
  })();
  const gap = first ? 'mt-3 first:mt-0' : '';

  if (m.role === 'user')
    return (
      <li data-testid="assistant-message" data-role="user" data-status={m.status} className={`flex justify-end ${gap}`}>
        <UserBubble time={time}>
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
                  className="mr-1.5 inline-block align-[-1px] text-white/85"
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
            <p data-testid="assistant-message-answers" className="mt-1.5 whitespace-pre-wrap break-words border-t border-white/30 pt-1.5 text-[12px] text-white/90">
              {spoken.answers}
            </p>
          )}
          {m.attachments && m.attachments.length > 0 && (
            <ul aria-label="Attached files" className="mt-1.5 flex flex-wrap gap-1.5">
              {m.attachments.map((a) => (
                <li
                  key={a.id}
                  data-testid="assistant-message-attachment"
                  className="max-w-full truncate rounded-full bg-white/20 px-2.5 py-0.5 text-xs text-white"
                >
                  {a.name}
                </li>
              ))}
            </ul>
          )}
          {delivered && <span className="sr-only">Delivered</span>}
        </UserBubble>
      </li>
    );

  const showForm = m.status === 'done' && m.form && onSubmitForm;
  const showText = !!m.content;
  // The text joins the card of the confirm card or question form that comes with it: one message, one card.
  const leadInAction = !!m.action && showText;
  const leadInForm = !!showForm && showText && !m.action;
  const textInCard = leadInAction || leadInForm;
  const showBubble = (showText && !textInCard) || waiting || (m.status === 'streaming' && !!statusLine) || m.status === 'stopped' || (m.status === 'error' && !!m.error);
  const settled = m.status === 'done' || m.status === 'stopped' || m.status === 'error';
  const suggestions =
    latest && onSuggest && !streaming && m.status === 'done' && !m.form && m.suggestions?.length
      ? m.suggestions.slice(0, 4)
      : null;

  return (
    <li data-testid="assistant-message" data-role={m.role} data-status={m.status} className={`flex flex-col gap-2 text-[13.5px] leading-snug ${gap}`}>
      <div className="flex items-start gap-2">
        {first ? <Avatar /> : <span className="w-6 shrink-0" />}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          <span className="sr-only">Assistant said: </span>
          {showBubble && (
            <div className={CARD}>
              {showText && !textInCard && <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} />}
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
                    <button type="button" onClick={onRetry} data-testid="assistant-retry" className={`mt-2 ${pillClass(false)}`}>
                      <span aria-hidden="true">🔄</span>
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {m.action && <ActionCard action={m.action} onPatch={onActionPatch} onRefresh={onActionRefresh} onSwitch={onActionSwitch} onNavigate={onNavigate} lead={leadInAction ? <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} /> : undefined} />}
          {showForm && <AssistantForm key={m.form!.id} form={m.form} onSubmit={onSubmitForm!} answersRef={formAnswersRef} lead={leadInForm ? <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} /> : undefined} />}
          {suggestions && <SuggestionChips items={suggestions} onPick={onSuggest!} testId="assistant-suggestion" />}
          {settled && !waiting && <TimeLine time={time} />}
        </div>
      </div>
    </li>
  );
}
