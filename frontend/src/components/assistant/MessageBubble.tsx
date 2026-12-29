import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { MessageText } from './MessageText';
import { ActionCard } from './ActionCard';
import { DocButtons } from './DocButtons';
import { GuideBlock } from './GuideBlock';
import { TypingBubble } from './TypingBubble';
import { actionNext } from '@/utils/assistant-guide.utils';
import { suggestionChips } from '@/utils/assistant-talk/chips';
import { timeIST } from '@/utils/date.utils';
import { CARD_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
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
  /** Switches a booking card's sourcing mode (a new card replaces it). */
  onActionSwitch?: (id: string, mode: 'BROADCAST' | 'CONTRACT') => Promise<string | void>;
  /** The AI's quick replies and a way back to the open question; only passed for the latest message. */
  suggestions?: string[];
  continueChip?: GuideChip | null;
  /** A tapped choice. Earlier messages keep theirs, so an earlier answer can be changed. */
  onGuidePick: (intent: GuideIntent, said: string) => void;
  onMore: (m: ChatMessage) => void;
  /** True while any reply loads: choices wait. */
  guideDisabled?: boolean;
  /** A message the chat has moved past: everything in it that acts is switched off (links to pages are not blocks of chat state, but the whole guide block is inert). */
  locked?: boolean;
  isSelected?: (m: ChatMessage, chip: GuideChip) => boolean;
  isLive?: (intent: GuideIntent | undefined) => boolean;
  /** Retry for a guided step that failed to load. */
  onGuideRetry?: (messageId: string, intent: GuideIntent) => void;
  /** The open booking's summary, editable in place. */
  editorFor?: (m: ChatMessage) => BookingEditor | null;
}

const stamp = (at?: string) => {
  try {
    return at ? timeIST(at) : '';
  } catch {
    return '';
  }
};

/** Small square avatar beside the first message of an assistant run. */
function Avatar() {
  return (
    <span aria-hidden="true" className="mt-0.5 inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-lg bg-brand-tint">
      <Sparkle size={14} className="text-brand" />
    </span>
  );
}

/** One chat message: the user's on the right in solid teal, the assistant's on the left in one white card with a small avatar; its buttons and time sit below the card. */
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
  onActionSwitch,
  suggestions,
  continueChip,
  onGuidePick,
  onMore,
  guideDisabled,
  locked,
  isSelected,
  isLive,
  onGuideRetry,
  editorFor,
}: Props) {
  if (m.hidden) return null;
  const gap = grouped ? 'mt-1' : 'mt-2 first:mt-0';
  const time = stamp(m.at);

  if (m.role === 'user') {
    const spoken = (() => {
      if (m.source !== 'voice') return null;
      const at = m.content.lastIndexOf('\nSpoken: ');
      return at < 0 ? null : { answers: m.content.slice(0, at), said: m.content.slice(at + 9) };
    })();
    return (
      <li data-testid="assistant-message" data-role="user" data-status={m.status} className={`flex justify-end ${gap}`}>
        <div className={`flow-root min-w-0 max-w-[85%] rounded-card rounded-br-sm bg-brand px-2.5 py-1.5 text-white ${TEXT.body}`}>
          <span className="sr-only">You said: </span>
          <p className="whitespace-pre-wrap break-words">
            {m.source === 'voice' && (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-testid="assistant-message-voice" className="mr-1.5 inline-block align-[-1px] text-white/85">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
                <span className="sr-only">(spoken) </span>
              </>
            )}
            {spoken ? spoken.said : m.content}
          </p>
          {time && <p className={`mt-0.5 text-right ${TEXT.time} text-white/85`}>{time}</p>}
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
      </li>
    );
  }

  const waiting = m.status === 'streaming' && m.content === '';
  const settled = !waiting && m.status === 'done';
  // What to offer under a card follows the card's state: waiting, confirmed, cancelled or expired.
  const nextBlock: Block | null = m.action && !(carrier && m.guide) && (m.changeIntent || !suggestions?.length) ? actionNext(m.action, { carrier, change: m.changeIntent }) : null;
  const showText = !!m.content;
  // The text joins the card of the confirm card that comes with it: one message, one card.
  const leadInAction = !!m.action && showText;
  const showBubble = (showText && !leadInAction) || waiting || (m.status === 'streaming' && !!statusLine) || m.status === 'stopped' || (m.status === 'error' && !!m.error);
  // The latest AI reply offers its suggestions (and a way back to the open question) like any other choices.
  const extra: GuideChip[] = [...(continueChip ? [continueChip] : []), ...(suggestions ? suggestionChips(suggestions.slice(0, 4)) : [])];
  const aiBlock: Block | null = m.status === 'done' && !m.guide && extra.length ? { chips: extra } : null;
  const select = isSelected ? (c: GuideChip) => isSelected(m, c) : undefined;
  const text = showText ? <MessageText content={m.content} trips={m.trips} onNavigate={onNavigate} /> : null;
  const btn = optionClass(false);

  return (
    <li
      data-testid="assistant-message"
      data-role="assistant"
      data-status={m.status}
      data-question={m.talk?.key}
      className={`flex items-start gap-2 ${gap}`}
    >
      {grouped ? <span className="w-6 shrink-0" /> : <Avatar />}
      <div className="flex min-w-0 max-w-full flex-1 flex-col items-start gap-1.5">
        <span className="sr-only">Assistant said: </span>
        {showBubble && (
          <div className={`flow-root ${CARD_CLASS} ${TEXT.body}`} {...(m.greeting ? { 'data-testid': 'assistant-empty' } : {})}>
            {showText && !leadInAction && text}
            {waiting && <TypingBubble label={m.pendingLabel || 'One moment'} visibleText={statusLine} />}
            {m.status === 'streaming' && !waiting && statusLine && <p data-testid="assistant-status" className={`mt-1 ${TEXT.support} text-ink-muted`}>{statusLine}</p>}
            {m.status === 'stopped' && <p className={`mt-1 ${TEXT.support} text-ink-muted`}>Stopped.</p>}
            {m.status === 'error' && m.error && (
              <div role="alert" data-testid="assistant-error" className={`mt-1 rounded-btn bg-tone-danger-bg px-2.5 py-1.5 ${TEXT.support} text-tone-danger`}>
                <p>{m.error.message}</p>
                {m.error.retryable && m.retryIntent && onGuideRetry && (
                  <button type="button" className={`mt-1.5 ${btn}`} onClick={() => onGuideRetry(m.id, m.retryIntent!)} data-testid="assistant-retry">
                    <span aria-hidden="true" className="deco" data-icon="🔄" />
                    Try again
                  </button>
                )}
                {m.error.retryable && !m.retryIntent && canRetry && (
                  <button type="button" className={`mt-1.5 ${btn}`} onClick={onRetry} data-testid="assistant-retry">
                    <span aria-hidden="true" className="deco" data-icon="🔄" />
                    Try again
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {m.action && (
          <div className="w-full max-w-full">
            <ActionCard
              key={m.action.id}
              action={m.action}
              onPatch={onActionPatch}
              onRefresh={onActionRefresh}
              onNavigate={onNavigate}
              onSwitch={carrier ? undefined : onActionSwitch}
              // A booking from the chat: Edit details sits in the card and asks what to change.
              onEdit={m.changeIntent && !carrier ? () => onGuidePick(m.changeIntent!, 'Edit details') : undefined}
              editDisabled={guideDisabled || (isLive ? !isLive(m.changeIntent) : false)}
              // Kept while a change is worked out: the editor waits open, so a refusal is shown in it.
              editor={!carrier ? editorFor?.(m) : null}
              locked={guideDisabled}
              lead={leadInAction ? text : undefined}
            />
          </div>
        )}
        {m.status === 'done' && m.guide?.docs?.length ? <DocButtons docs={m.guide.docs} /> : null}
        <div className={`w-full min-w-0 max-w-full ${locked ? 'opacity-70' : ''}`} data-locked={locked ? 'true' : undefined} {...(locked ? ({ inert: '' } as Record<string, string>) : {})}>
          {m.status === 'done' && nextBlock && (
            <GuideBlock block={nextBlock} onPick={onGuidePick} onNavigate={onNavigate} onMore={() => onMore({ ...m, guide: nextBlock })} expanded={m.expanded} disabled={guideDisabled} />
          )}
          {(m.status === 'done' || m.status === 'error') && m.guide && (
            <GuideBlock block={m.guide} onPick={onGuidePick} onNavigate={onNavigate} onMore={() => onMore(m)} expanded={m.expanded} disabled={guideDisabled || locked} isSelected={select} isLive={isLive} chosen={m.chosen} />
          )}
          {aiBlock && <GuideBlock block={aiBlock} onPick={onGuidePick} onNavigate={onNavigate} onMore={() => onMore({ ...m, guide: aiBlock })} expanded={m.expanded} disabled={guideDisabled} isLive={isLive} />}
        </div>
        {time && settled && <span className={`px-1 ${TEXT.time} text-ink-muted`}>{time}</span>}
      </div>
    </li>
  );
}
