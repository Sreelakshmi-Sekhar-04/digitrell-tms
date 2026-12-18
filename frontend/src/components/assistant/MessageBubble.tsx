import { Button } from '@/components/ui/Button';
import { MessageText } from './MessageText';
import { ActionCard } from './ActionCard';
import { GuideBlock } from './GuideBlock';
import { TypingBubble } from './TypingBubble';
import { actionNext } from '@/utils/assistant-guide.utils';
import { suggestionChips } from '@/utils/assistant-talk/chips';
import { timeIST } from '@/utils/date.utils';
import { AI_BUBBLE_CLASS, TEXT, USER_BUBBLE_CLASS } from '@/constants/assistant.styles';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import type { AssistantAction, BookingEditor, ChatMessage, GuideBlock as Block, GuideChip, GuideIntent } from '@/types/assistant.types';

interface Props {
  message: ChatMessage;
  /** The same side as the message before it: closer together. */
  grouped: boolean;
  statusLine: string | null;
  /** The carrier desk: next steps under a card use carrier wording. */
  carrier?: boolean;
  canRetry: boolean;
  onRetry: () => void;
  onNavigate: () => void;
  onActionPatch: (id: string, patch: Partial<AssistantAction>) => void;
  onActionRefresh: (actionId: string) => Promise<boolean> | void;
  /** The AI's quick replies and a way back to the open question; only passed for the latest message. */
  suggestions?: string[];
  continueChip?: GuideChip | null;
  /** A tapped choice. Earlier messages keep theirs, so an earlier answer can be changed. */
  onGuidePick: (intent: GuideIntent, said: string) => void;
  onMore: (m: ChatMessage) => void;
  /** True while any reply loads: choices wait. */
  guideDisabled?: boolean;
  isSelected?: (m: ChatMessage, chip: GuideChip) => boolean;
  isLive?: (intent: GuideIntent | undefined) => boolean;
  /** Retry for a guided step that failed to load. */
  onGuideRetry?: (messageId: string, intent: GuideIntent) => void;
  /** The open booking's summary, editable in place. */
  editorFor?: (m: ChatMessage) => BookingEditor | null;
  /** A later block of the same kind replaced this one: its form is read-only. */
  superseded?: boolean;
}

const stamp = (at?: string) => {
  try {
    return at ? timeIST(at) : '';
  } catch {
    return '';
  }
};

/**
 * One chat message: the user's on the right in a dark teal bubble, the assistant's on the left in a white card beside a
 * small sparkle avatar (shown on the first of a run of assistant messages). The time sits under each message.
 */
export function MessageBubble({
  message: m,
  grouped,
  statusLine,
  carrier = false,
  canRetry,
  onRetry,
  onNavigate,
  onActionPatch,
  onActionRefresh,
  suggestions,
  continueChip,
  onGuidePick,
  onMore,
  guideDisabled,
  isSelected,
  isLive,
  onGuideRetry,
  editorFor,
  superseded,
}: Props) {
  if (m.hidden) return null;
  const gap = grouped ? 'mt-1.5' : 'mt-3 first:mt-0';
  const time = stamp(m.at);

  if (m.role === 'user') {
    const spoken = (() => {
      if (m.source !== 'voice') return null;
      const at = m.content.lastIndexOf('\nSpoken: ');
      return at < 0 ? null : { answers: m.content.slice(0, at), said: m.content.slice(at + 9) };
    })();
    return (
      <li data-testid="assistant-message" data-role="user" data-status={m.status} className={`flex flex-col items-end pl-10 ${gap}`}>
        <div className={`flow-root min-w-0 max-w-[82%] ${USER_BUBBLE_CLASS} ${TEXT.body}`}>
          <span className="sr-only">You said: </span>
          <p className="whitespace-pre-wrap break-words">
            {m.source === 'voice' && (
              <>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-testid="assistant-message-voice" className="mr-1.5 inline-block align-[-1px] opacity-80">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
                <span className="sr-only">(spoken) </span>
              </>
            )}
            {spoken ? spoken.said : m.content}
          </p>
          {m.attachments && m.attachments.length > 0 && (
            <ul aria-label="Attached files" className="mt-1 flex flex-wrap gap-1.5">
              {m.attachments.map((a) => (
                <li key={a.id} data-testid="assistant-message-attachment" className={`max-w-full truncate rounded-full bg-white/20 px-2 py-0.5 text-white ${TEXT.small}`}>
                  {a.name}
                </li>
              ))}
            </ul>
          )}
        </div>
        {time && <span data-testid="assistant-time" className={`mr-1 mt-1 ${TEXT.time} text-ink-muted`}>{time}</span>}
      </li>
    );
  }

  const waiting = m.status === 'streaming' && m.content === '';
  const showTime = !!time && !waiting && m.status === 'done';
  // What to offer under a card follows the card's state: waiting, confirmed, cancelled or expired.
  const nextBlock: Block | null = m.action && !(carrier && m.guide) && (m.changeIntent || !suggestions?.length) ? actionNext(m.action, { carrier, change: m.changeIntent }) : null;
  const showBubble = !!m.content || waiting || (m.status === 'streaming' && !!statusLine) || m.status === 'stopped' || (m.status === 'error' && !!m.error);
  // The latest AI reply offers its suggestions (and a way back to the open question) like any other choices.
  const extra: GuideChip[] = [...(continueChip ? [continueChip] : []), ...(suggestions ? suggestionChips(suggestions.slice(0, 4)) : [])];
  const aiBlock: Block | null = m.status === 'done' && !m.guide && extra.length ? { chips: extra } : null;
  const select = isSelected ? (c: GuideChip) => isSelected(m, c) : undefined;

  return (
    <li
      data-testid="assistant-message"
      data-role="assistant"
      data-status={m.status}
      data-question={m.talk?.key}
      className={`flex items-start gap-2 pr-3 ${gap}`}
    >
      {/* The sparkle avatar marks where the assistant starts talking; follow-on messages keep the same indent. */}
      <span aria-hidden="true" data-testid="assistant-avatar" className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-white shadow-sm ${grouped ? 'invisible' : ''}`}>
        <Sparkle size={17} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start">
      <div className="min-w-0 max-w-full">
        <span className="sr-only">Assistant said: </span>
        {showBubble && (
          <div className={`flow-root ${AI_BUBBLE_CLASS} ${TEXT.body}`} {...(m.greeting ? { 'data-testid': 'assistant-empty' } : {})}>
            {m.content && <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} />}
            {waiting && <TypingBubble label={m.pendingLabel || 'One moment'} visibleText={statusLine} />}
            {m.status === 'streaming' && !waiting && statusLine && <p data-testid="assistant-status" className={`mt-1 ${TEXT.support} text-ink-muted`}>{statusLine}</p>}
            {m.status === 'stopped' && <p className={`mt-1 ${TEXT.support} text-ink-muted`}>Stopped.</p>}
            {m.status === 'error' && m.error && (
              <div role="alert" data-testid="assistant-error" className={`mt-1 rounded-btn bg-tone-danger-bg px-2.5 py-1.5 ${TEXT.support} text-tone-danger`}>
                <p>{m.error.message}</p>
                {m.error.retryable && m.retryIntent && onGuideRetry && (
                  <Button size="sm" variant="secondary" className="mt-1.5" onClick={() => onGuideRetry(m.id, m.retryIntent!)} data-testid="assistant-retry">
                    Try again
                  </Button>
                )}
                {m.error.retryable && !m.retryIntent && canRetry && (
                  <Button size="sm" variant="secondary" className="mt-1.5" onClick={onRetry} data-testid="assistant-retry">
                    Try again
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {m.action && (
        <div className="w-full max-w-full">
          <ActionCard
            action={m.action}
            onPatch={onActionPatch}
            onRefresh={onActionRefresh}
            onNavigate={onNavigate}
            // A booking from the chat: Edit details sits in the card and asks what to change.
            onEdit={m.changeIntent && !carrier ? () => onGuidePick(m.changeIntent!, 'Edit details') : undefined}
            editDisabled={guideDisabled || (isLive ? !isLive(m.changeIntent) : false)}
            editor={!carrier && !guideDisabled ? editorFor?.(m) : null}
          />
        </div>
      )}
      <div className="w-full min-w-0 max-w-full">
        {m.status === 'done' && nextBlock && (
          <GuideBlock block={nextBlock} onPick={onGuidePick} onNavigate={onNavigate} onMore={() => onMore({ ...m, guide: nextBlock })} expanded={m.expanded} disabled={guideDisabled} />
        )}
        {(m.status === 'done' || m.status === 'error') && m.guide && (
          <GuideBlock block={m.guide} onPick={onGuidePick} onNavigate={onNavigate} onMore={() => onMore(m)} expanded={m.expanded} disabled={guideDisabled} isSelected={select} isLive={isLive} superseded={superseded} />
        )}
        {aiBlock && <GuideBlock block={aiBlock} onPick={onGuidePick} onNavigate={onNavigate} onMore={() => onMore({ ...m, guide: aiBlock })} expanded={m.expanded} disabled={guideDisabled} isLive={isLive} />}
      </div>
      {showTime && <span data-testid="assistant-time" className={`ml-1 mt-1 ${TEXT.time} text-ink-muted`}>{time}</span>}
      </div>
    </li>
  );
}
