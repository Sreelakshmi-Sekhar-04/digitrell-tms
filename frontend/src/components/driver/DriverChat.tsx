'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { Composer } from '@/components/assistant/Composer';
import { DocButtons } from '@/components/assistant/DocButtons';
import { TypingBubble } from '@/components/assistant/TypingBubble';
import { DriverChatHeader, DriverChatList } from '@/components/driver/DriverChatList';
import { TripSteps } from '@/components/driver/TripSteps';
import { useAssistantVoice } from '@/hooks/useAssistantVoice';
import { useDriverChat } from '@/hooks/useDriverChat';
import { CARD_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
import { dayDivider } from '@/utils/assistant-groups.utils';
import { dateTimeIST, timeIST } from '@/utils/date.utils';
import { tripHref } from '@/utils/driver.utils';
import { chatRows, GENERAL, unreadIn, type DriverMsg } from '@/utils/driver-chats.utils';

const stamp = (at: string) => {
  try {
    return timeIST(at);
  } catch {
    return '';
  }
};

interface Props {
  /** The window is open (the chat stays mounted while closed). */
  open: boolean;
  /** Changes each time the window is opened: the text box takes focus. */
  focusKey: number;
  /** A link inside the chat was followed: on a phone the window closes. */
  onNavigate: () => void;
  /** How many notices are unread: the launcher shows it while the window is closed. */
  onUnread: (count: number) => void;
  /** A refresh puts the window back as it was. */
  onRestore: (open: boolean) => void;
}

/**
 * A small guided chat for drivers: a list of chats (General and one per trip), and each chat with its own text box.
 * There is no AI: /api/assistant refuses drivers. It looks like the assistant (same rows, type scale, cards and choices).
 */
export function DriverChat({ open, focusKey, onNavigate, onUnread, onRestore }: Props) {
  const c = useDriverChat({ open, onRestore });
  const { msgs, trips, details, openKey } = c;
  const [voiceUsed, setVoiceUsed] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const openKeyRef = useRef(openKey);
  openKeyRef.current = openKey;
  const voice = useAssistantVoice((t) => {
    setVoiceUsed(true);
    if (openKeyRef.current && t.trim()) void c.handle(openKeyRef.current, t.trim());
  });
  const { cancel: cancelVoice } = voice;
  // A recording belongs to the chat it was started in.
  useEffect(() => {
    cancelVoice();
  }, [open, openKey, cancelVoice]);

  const unread = msgs.filter((m) => m.role === 'bot' && m.kind === 'notice' && m.unread).length;
  useEffect(() => onUnread(unread), [unread, onUnread]);

  const shown = openKey ?? 'list';
  const mine = openKey ? msgs.filter((m) => m.chat === openKey) : [];
  const trip = openKey && openKey !== GENERAL ? trips[openKey] : undefined;
  const lastSteps = [...mine].reverse().find((m) => m.role === 'bot' && m.kind === 'steps')?.id;
  const { scrolls } = c;

  /** Each chat keeps its place; at the end it follows new messages. */
  const place = useCallback(() => {
    const b = bodyRef.current;
    if (!b) return;
    b.scrollTop = scrolls.current.get(shown) ?? (shown === 'list' ? 0 : b.scrollHeight);
  }, [shown, scrolls]);
  useLayoutEffect(place, [place, open, mine.length, c.loading, c.thinking, details]);
  const onScroll = () => {
    const b = bodyRef.current;
    if (!b || !open) return;
    const atEnd = b.scrollHeight - b.scrollTop - b.clientHeight < 40;
    if (atEnd && shown !== 'list') scrolls.current.delete(shown);
    else scrolls.current.set(shown, b.scrollTop);
  };

  const draft = openKey ? (c.drafts[openKey] ?? '') : '';
  const send = () => {
    const text = draft.trim();
    if (!openKey || !text) return;
    c.setDraft(openKey, '');
    void c.handle(openKey, text);
  };

  const bubble = (m: DriverMsg, i: number) => {
    const prev = mine[i - 1];
    const grouped = !!prev && prev.role === m.role;
    const gap = prev ? (grouped ? 'mt-1' : 'mt-2.5') : '';
    if (m.role === 'me')
      return (
        <li data-testid="driver-chat-message" data-role="me" className={`flex justify-end ${gap}`}>
          <div className={`flow-root min-w-0 max-w-[85%] rounded-card rounded-br-sm bg-brand px-2.5 py-1.5 text-white ${TEXT.body}`}>
            <span className="sr-only">You said: </span>
            <p className="whitespace-pre-wrap break-words">{m.text}</p>
            <p className={`mt-0.5 text-right ${TEXT.time} text-white/85`}>{stamp(m.at)}</p>
          </div>
        </li>
      );
    const detail = m.kind === 'steps' ? details[m.tripId] : undefined;
    const noticeTrip = m.kind === 'notice' && m.notice.tripId ? trips[m.notice.tripId] : undefined;
    const readable = noticeTrip?.group !== 'gone';
    return (
      <li data-testid="driver-chat-message" data-role="bot" data-kind={m.kind} className={`flex items-start gap-2 ${gap}`}>
        {grouped ? (
          <span className="w-6 shrink-0" />
        ) : (
          <span aria-hidden="true" className="mt-0.5 inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-lg bg-brand-tint">
            <Sparkle size={14} className="text-brand" />
          </span>
        )}
        <div className="flex min-w-0 max-w-full flex-1 flex-col items-start gap-1.5">
          <span className="sr-only">Assistant said: </span>
          <div className={`flow-root ${CARD_CLASS} ${TEXT.body}`}>
            <p className="break-words">{m.text}</p>
            {m.kind === 'steps' && m.id === lastSteps && detail && (
              <div className="mt-2">
                <TripSteps chat trip={detail} request={m.request} onDone={(said) => void c.stepDone(m.chat, m.tripId, said, !!m.request)} />
                {(detail.lrNumber || detail.podUploaded) && (
                  <button type="button" data-testid="driver-chat-docs" onClick={() => c.documents(m.chat === GENERAL ? GENERAL : m.tripId)} className={`mt-2 mr-1.5 ${optionClass(false)}`}>
                    Documents
                  </button>
                )}
                <Link href={tripHref(detail.id)} onClick={onNavigate} className={`mt-2 ${optionClass(false)}`}>
                  Open trip details
                </Link>
              </div>
            )}
          </div>
          {m.kind === 'text' && m.open && (
            <button type="button" data-testid="driver-chat-open-other" onClick={() => c.enter(m.open!.id)} className={optionClass(false)}>
              Open {m.open.number} chat
            </button>
          )}
          {m.kind === 'which' && !m.used && (
            <div role="group" aria-label="Choices" data-testid="driver-which" className="flex flex-wrap gap-[5px]">
              {m.choices.map((o) => (
                <button key={o.id} type="button" onClick={() => c.pick(m, o.id)} className={optionClass(false)}>
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {(m.kind === 'steps' || m.kind === 'docs') && m.docs?.length ? <DocButtons docs={m.docs} testId="driver-docs" /> : null}
          {m.kind === 'notice' && m.notice.kind === 'LR_ISSUED' && m.notice.tripId && readable ? (
            <DocButtons testId="driver-docs" docs={[{ key: 'LR', label: 'LR', path: `/driver/trips/${m.notice.tripId}/lr`, html: true, filename: `LR-${/LR issued: (\S+)/.exec(m.notice.title)?.[1] ?? /^[A-Z]{2,5}-\d+/.exec(m.notice.title)?.[0] ?? 'trip'}` }]} />
          ) : null}
          {m.kind === 'notice' && !m.done && (
            <div role="group" aria-label="Choices" className="flex flex-wrap gap-[5px]">
              <button type="button" onClick={() => void c.ackNotice(m)} data-testid="notice-ack" className={optionClass(false)}>
                Acknowledge
              </button>
              {m.notice.tripId && readable && (
                <Link
                  href={tripHref(m.notice.tripId)}
                  onClick={() => {
                    c.viewNotice(m);
                    onNavigate();
                  }}
                  data-testid="notice-view"
                  className={optionClass(false)}
                >
                  View
                </Link>
              )}
            </div>
          )}
          <span className={`px-1 ${TEXT.time} text-ink-muted`}>{m.kind === 'notice' ? dateTimeIST(m.notice.createdAt) : stamp(m.at)}</span>
        </div>
      </li>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {openKey && (
        <DriverChatHeader trip={trip} onBack={c.back} onDocs={trip && trip.group !== 'gone' ? () => c.documents(trip.id) : undefined} />
      )}
      <div ref={bodyRef} onScroll={onScroll} data-testid="driver-chat" className="assistant-chat-bg min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 [scrollbar-color:#CBD5D1_transparent] [scrollbar-width:thin]">
        {c.loading && !msgs.length && <TypingBubble label="Loading your trips" />}
        {c.error && (
          <p role="alert" className={`mb-2 ${CARD_CLASS} ${TEXT.body} text-tone-danger`}>
            {c.error}
          </p>
        )}
        {!openKey && !(c.loading && !msgs.length) && (
          <DriverChatList rows={chatRows(trips, msgs)} msgs={msgs} details={details} onOpen={c.enter} leftKey={c.leftKey} />
        )}
        {openKey && (
          <ul key={openKey} aria-label="Chat with your trips" aria-live="polite" data-testid="driver-chat-messages" className="flex flex-col">
            {mine.map((m, i) => {
              const divider = dayDivider(mine[i - 1]?.at, m.at);
              return (
                <Fragment key={m.id}>
                  {divider && (
                    <li role="separator" aria-label={divider} className="my-2 flex justify-center">
                      <span className={`${TEXT.small} font-medium text-ink-muted`}>{divider}</span>
                    </li>
                  )}
                  {bubble(m, i)}
                </Fragment>
              );
            })}
            {c.thinking === openKey && (
              <li className="mt-2.5">
                <TypingBubble label="One moment" />
              </li>
            )}
          </ul>
        )}
      </div>
      {openKey && (
        <div className="shrink-0 border-t border-line bg-surface px-2.5 py-2">
          <Composer
            key={openKey}
            placeholder='Type an update, e.g. "reached pickup"'
            secondary
            value={draft}
            onChange={(v) => c.setDraft(openKey, v)}
            streaming={false}
            onSend={send}
            onStop={() => undefined}
            focusKey={focusKey}
            attachments={[]}
            attachProblems={[]}
            onAttach={() => undefined}
            onRemoveAttachment={() => undefined}
            voice={voice}
            showMic
            noAttach
          />
          {voice.enabled && voice.mode === 'browser' && voiceUsed && (
            <p className={`mt-1 ${TEXT.meta} text-ink-muted`} data-testid="assistant-voice-privacy">
              Your browser&apos;s speech service converts your voice to text.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
