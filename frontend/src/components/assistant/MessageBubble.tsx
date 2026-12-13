import type { MutableRefObject } from 'react';
import { Button } from '@/components/ui/Button';
import { Sparkle, TypingDots } from '@/components/dashboard/AiInsightParts';
import { MessageText } from './MessageText';
import { ActionCard } from './ActionCard';
import { SuggestionChips } from './SuggestionChips';
import { AssistantForm } from './AssistantForm';
import { GuideBlock } from './GuideBlock';
import type { AssistantAction, ChatMessage, GuideIntent } from '@/types/assistant.types';

interface Props {
  message: ChatMessage;
  statusLine: string | null;
  canRetry: boolean;
  onRetry: () => void;
  onNavigate: () => void;
  onActionPatch: (id: string, patch: Partial<AssistantAction>) => void;
  onActionRefresh: () => void;
  /** Quick replies; only passed for the latest message while no reply is loading. */
  suggestions?: string[];
  onSuggest?: (text: string) => void;
  /** Only passed for the latest message while no reply is loading; sends the filled form (lines, and values by key). */
  onSubmitForm?: (text: string, values: Record<string, string>) => void;
  /** A tapped guided option or record. Earlier messages keep theirs, so an earlier choice can be changed. */
  onGuidePick?: (intent: GuideIntent, said: string) => void;
  /** True while any reply loads: guided options wait. */
  guideDisabled?: boolean;
  /** Retry for a guided step that failed to load. */
  onGuideRetry?: (messageId: string, intent: GuideIntent) => void;
  /** Registers the open form's answers reader (latest message only). */
  formAnswersRef?: MutableRefObject<(() => string) | null>;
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
  suggestions,
  onSuggest,
  onSubmitForm,
  formAnswersRef,
  onGuidePick,
  guideDisabled,
  onGuideRetry,
}: Props) {
  const waiting = m.status === 'streaming' && m.content === '';
  // A voice answer to an open card: the chosen answers, then "Spoken: …".
  const spoken = (() => {
    if (m.source !== 'voice') return null;
    const at = m.content.lastIndexOf('\nSpoken: ');
    return at < 0 ? null : { answers: m.content.slice(0, at), said: m.content.slice(at + 9) };
  })();

  if (m.role === 'user')
    return (
      <li data-testid="assistant-message" data-role="user" data-status={m.status} className="flex justify-end">
        <div className="max-w-[80%] min-w-0 rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-white shadow-sm">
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
                  className="mr-1.5 inline-block align-[-1px] opacity-80"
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
            <p data-testid="assistant-message-answers" className="mt-1.5 whitespace-pre-wrap break-words border-t border-white/25 pt-1.5 text-[12px] opacity-85">
              {spoken.answers}
            </p>
          )}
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

  const showForm = m.status === 'done' && m.form && onSubmitForm;
  const showBubble = !!m.content || waiting || (m.status === 'streaming' && !!statusLine) || m.status === 'stopped' || (m.status === 'error' && !!m.error);

  return (
    <li data-testid="assistant-message" data-role={m.role} data-status={m.status} className="flex items-start gap-2.5">
      <span className="mt-0.5 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-tint sm:inline-flex" aria-hidden="true">
        <Sparkle size={15} />
      </span>
      <div className="min-w-0 flex-1 text-sm leading-relaxed">
        <span className="sr-only">Assistant said: </span>
        {showBubble && (
          <div className="rounded-2xl rounded-tl-md border border-line bg-white px-4 py-3 shadow-sm">
            {m.content && <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} />}
            {waiting && (
              <div data-testid="assistant-status" className="flex items-center gap-2 text-[13px] text-ink-muted">
                <TypingDots />
                <span>{m.pendingLabel || statusLine || 'Thinking…'}</span>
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
                {m.error.retryable && m.retryIntent && onGuideRetry && (
                  <Button size="sm" variant="secondary" className="mt-2" onClick={() => onGuideRetry(m.id, m.retryIntent!)} data-testid="assistant-retry">
                    Retry
                  </Button>
                )}
                {m.error.retryable && !m.retryIntent && canRetry && (
                  <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry} data-testid="assistant-retry">
                    Retry
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        {m.action && <ActionCard action={m.action} onPatch={onActionPatch} onRefresh={onActionRefresh} onNavigate={onNavigate} />}
        {m.status === 'done' && m.guide && onGuidePick && (
          <GuideBlock block={m.guide} onPick={onGuidePick} onNavigate={onNavigate} disabled={guideDisabled} />
        )}
        {showForm && <AssistantForm key={m.form!.id} form={m.form} onSubmit={onSubmitForm!} answersRef={formAnswersRef} />}
        {m.status === 'done' && !showForm && suggestions && onSuggest && (
          <SuggestionChips items={suggestions.slice(0, 4)} onPick={onSuggest} testId="assistant-suggestion" />
        )}
      </div>
    </li>
  );
}
