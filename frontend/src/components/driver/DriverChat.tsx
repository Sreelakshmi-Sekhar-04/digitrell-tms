'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { TypingBubble } from '@/components/assistant/TypingBubble';
import { TripSteps } from '@/components/driver/TripSteps';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CARD_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
import { DRIVER_NOTICE_KINDS, DRIVER_NOTICE_LINES, STEP_LABELS } from '@/constants/driver.constants';
import { FEED_EVENT } from '@/utils/assistant-offer.carrier';
import { acknowledge } from '@/utils/driver.api';
import { dateTimeIST, timeIST } from '@/utils/date.utils';
import { tripHref } from '@/utils/driver.utils';
import { parseDriverText } from '@/utils/driver-chat.utils';
import type { DriverStep, DriverTrip, DriverTripRow, ProblemKind } from '@/types/driver.types';
import type { NotificationFeed, NotificationItem } from '@/types/notification.types';

type Msg =
  | { id: string; role: 'me'; text: string; at: string }
  | { id: string; role: 'bot'; kind: 'text'; text: string; at: string }
  | { id: string; role: 'bot'; kind: 'notice'; text: string; notice: NotificationItem; done: boolean; at: string }
  | { id: string; role: 'bot'; kind: 'steps'; text: string; at: string; request?: { step: DriverStep; kind?: ProblemKind } };

let counter = 0;
const nid = () => `m${++counter}`;
const now = () => new Date().toISOString();
const stamp = (at: string) => {
  try {
    return timeIST(at);
  } catch {
    return '';
  }
};

/** A short, human line for a notice. The notice title carries the trip number and the details. */
const noticeText = (n: NotificationItem) => `${DRIVER_NOTICE_LINES[n.kind] ?? 'New notice.'} ${n.title}`.trim();

/** Fetches the driver's trips, and the detail of the one on the road (or the next one). */
async function currentTrip(): Promise<{ row: DriverTripRow | null; trip: DriverTrip | null }> {
  const { trips } = await api<{ trips: DriverTripRow[] }>('/driver/trips');
  const row = trips.find((t) => t.group === 'current') ?? trips.find((t) => t.group === 'upcoming') ?? null;
  if (!row) return { row: null, trip: null };
  const r = await api<{ trip: DriverTrip }>(`/driver/trips/${row.id}`);
  return { row, trip: r.trip };
}

/**
 * A small guided chat for drivers. There is no AI: /api/assistant refuses drivers. Everything here is read from, and sent to,
 * /api/driver and /api/notifications only. It looks like the assistant (same type scale, cards and choices).
 */
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Date-separator text, as in the assistant: "Today", "Yesterday", else "dd MMM". */
const dayLabel = (d: Date) => {
  const n = new Date();
  if (sameDay(d, n)) return 'Today';
  const y = new Date(n);
  y.setDate(n.getDate() - 1);
  if (sameDay(d, y)) return 'Yesterday';
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
};

interface Props {
  /** The window is open (the chat stays mounted while closed). */
  open: boolean;
  /** A link inside the chat was followed: on a phone the window closes. */
  onNavigate: () => void;
  /** New notices the chat said: the launcher counts them while the window is closed. */
  onNotices: (count: number) => void;
  /** A line the driver typed or spoke; `id` changes for every line. */
  inbox?: { id: number; text: string } | null;
}

export function DriverChat({ open, onNavigate, onNotices, inbox }: Props) {

  const { user } = useAuth();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [trip, setTrip] = useState<DriverTrip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seen = useRef<Set<string>>(new Set());
  const bodyRef = useRef<HTMLDivElement>(null);
  const [thinking, setThinking] = useState(false);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;

  const push = useCallback((...m: Msg[]) => setMsgs((x) => [...x, ...m]), []);
  const bot = (text: string): Msg => ({ id: nid(), role: 'bot', kind: 'text', text, at: now() });
  const me = (text: string): Msg => ({ id: nid(), role: 'me', text, at: now() });

  /** The trip's line and its tap choices, as the newest message. */
  const askNext = useCallback(async (lead?: string): Promise<Msg[]> => {
    const { row, trip: t } = await currentTrip();
    setTrip(t);
    if (!row || !t) return [bot(lead ? `${lead} You have no trip right now. I will tell you when one comes.` : 'You have no trip right now. I will tell you when one comes.')];
    const line = `${t.number}: ${t.pickup.city ?? '—'} to ${t.drop.city ?? '—'}, ${t.label.toLowerCase()}.`;
    return [{ id: nid(), role: 'bot', kind: 'steps', text: `${lead ? lead + ' ' : ''}${line} What next?`, at: now() }];
  }, []);

  /** Notices in the driver's own list that the chat has not said yet. */
  const takeNotices = useCallback((feed: NotificationFeed): Msg[] => {
    const fresh = feed.notifications
      .filter((n) => !n.read && DRIVER_NOTICE_KINDS.includes(n.kind) && !seen.current.has(n.id))
      .slice(0, 5)
      .reverse();
    fresh.forEach((n) => seen.current.add(n.id));
    return fresh.map((n) => ({ id: nid(), role: 'bot', kind: 'notice', text: noticeText(n), notice: n, done: false, at: now() }));
  }, []);

  // Opening: greet, say the new notices, then ask what is next on the current trip.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const feed = await api<NotificationFeed>('/notifications');
        const next = await askNext();
        if (!live) return;
        const notices = takeNotices(feed); // marked only by the run that is kept (dev runs effects twice)
        onNotices(notices.length);
        const first = (user?.name ?? '').split(' ')[0];
        // Notices the bell brought while this was loading are already in the list: keep them.
        setMsgs((x) => {
          const told = [...x.filter((m) => m.role === 'bot' && m.kind === 'notice'), ...notices];
          return [bot(`Hi ${first}. I can help you update your trips.${told.length ? ' You have new notices.' : ''}`), ...told, ...next];
        });
      } catch (err) {
        if (live) setError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New notices that arrive while the chat is open (the bell polls the same feed).
  useEffect(() => {
    const onFeed = async (e: Event) => {
      const notices = takeNotices((e as CustomEvent<NotificationFeed>).detail);
      if (!notices.length) return;
      onNotices(notices.length);
      try {
        push(...notices, ...(await askNext()));
      } catch {
        push(...notices);
      }
    };
    window.addEventListener(FEED_EVENT, onFeed);
    return () => window.removeEventListener(FEED_EVENT, onFeed);
  }, [takeNotices, askNext, push, onNotices]);

  useEffect(() => {
    const b = bodyRef.current;
    if (b && open) b.scrollTop = b.scrollHeight;
  }, [msgs.length, open, loading, thinking]);

  const settle = (id: string) => setMsgs((x) => x.map((m) => (m.id === id && m.role === 'bot' && m.kind === 'notice' ? { ...m, done: true } : m)));

  const ackNotice = async (m: Extract<Msg, { kind: 'notice' }>, echo = true) => {
    settle(m.id);
    if (echo) push(me('Acknowledge'));
    try {
      if (m.notice.kind === 'DRIVER_ASSIGNED' && m.notice.tripId) await acknowledge(m.notice.tripId);
      await api(`/notifications/${m.notice.id}/read`, { method: 'POST' });
      push(bot(m.notice.kind === 'DRIVER_ASSIGNED' ? 'Done. Your transporter knows you have seen it.' : 'Noted.'));
    } catch (err) {
      push(bot(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.'));
    }
  };

  const viewNotice = (m: Extract<Msg, { kind: 'notice' }>) => {
    settle(m.id);
    api(`/notifications/${m.notice.id}/read`, { method: 'POST' }).catch(() => undefined);
  };

  /** A typed or spoken line: matched to the same actions the tap choices do. Nothing is done on a guess. */
  const handle = async (text: string) => {
    push(me(text));
    setThinking(true);
    try {
      const intent = parseDriverText(text);
      const first = (user?.name ?? '').split(' ')[0];
      if (intent.kind === 'ack') {
        const n = [...msgsRef.current].reverse().find((m) => m.role === 'bot' && m.kind === 'notice' && !m.done);
        if (n && n.role === 'bot' && n.kind === 'notice') await ackNotice(n, false);
        else push(bot('You have no new notices to acknowledge.'));
        return;
      }
      if (intent.kind === 'greet') {
        push(bot(`Hi ${first}. I can help you update your trips.`), ...(await askNext()));
        return;
      }
      if (intent.kind === 'trip') {
        push(...(await askNext()));
        return;
      }
      const { row, trip: t } = await currentTrip();
      setTrip(t);
      if (!row || !t) {
        push(bot('You have no trip right now. I will tell you when one comes.'));
        return;
      }
      const line = `${t.number}: ${t.pickup.city ?? '—'} to ${t.drop.city ?? '—'}, ${t.label.toLowerCase()}.`;
      const steps = (lead: string, request?: { step: DriverStep; kind?: ProblemKind }): Msg => ({ id: nid(), role: 'bot', kind: 'steps', text: lead, at: now(), request });
      if (intent.kind === 'step' && t.allowed[intent.step]) {
        push(steps(`${STEP_LABELS[intent.step]}. ${line}`, { step: intent.step, kind: intent.problem }));
      } else if (intent.kind === 'step') {
        const any = Object.values(t.allowed).some(Boolean);
        push(steps(`You cannot do "${STEP_LABELS[intent.step]}" right now. ${line} ${any ? 'You can do these now:' : 'There is nothing to update right now.'}`));
      } else {
        push(steps(`I can help with trip updates. ${line} What next?`));
      }
    } catch (err) {
      push(bot(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.'));
    } finally {
      setThinking(false);
    }
  };
  const handleRef = useRef(handle);
  handleRef.current = handle;
  const lastInbox = useRef(0);
  useEffect(() => {
    if (!inbox || inbox.id === lastInbox.current) return;
    lastInbox.current = inbox.id;
    void handleRef.current(inbox.text);
  }, [inbox]);

  const lastSteps = [...msgs].reverse().find((m) => m.role === 'bot' && m.kind === 'steps')?.id;

  return (
    <div ref={bodyRef} className="assistant-chat-bg h-full overflow-y-auto overflow-x-hidden px-3 py-3 [scrollbar-color:#CBD5D1_transparent] [scrollbar-width:thin]">
      <ul aria-label="Chat with your trips" aria-live="polite" data-testid="driver-chat" className="flex flex-col">
        {loading && (
          <li>
            <TypingBubble label="Loading your trips" />
          </li>
        )}
        {error && (
          <li role="alert" className={`${CARD_CLASS} ${TEXT.body} text-tone-danger`}>
            {error}
          </li>
        )}
        {msgs.map((m, i) => {
          const prev = msgs[i - 1];
          const grouped = !!prev && prev.role === m.role;
          const gap = prev ? (grouped ? 'mt-1' : 'mt-2.5') : '';
          const day = new Date(m.at);
          const newDay = !prev || !sameDay(day, new Date(prev.at));
          return (
            <Fragment key={m.id}>
              {newDay && (
                <li role="separator" aria-label={dayLabel(day)} className="my-2 flex justify-center">
                  <span className={`${TEXT.small} font-medium text-ink-muted`}>{dayLabel(day)}</span>
                </li>
              )}
              {m.role === 'me' ? (
                <li data-testid="driver-chat-message" data-role="me" className={`flex justify-end ${gap}`}>
                  <div className={`flow-root min-w-0 max-w-[85%] rounded-card rounded-br-sm bg-brand px-2.5 py-1.5 text-white ${TEXT.body}`}>
                    <span className="sr-only">You said: </span>
                    <p className="whitespace-pre-wrap break-words">{m.text}</p>
                    <p className={`mt-0.5 text-right ${TEXT.time} text-white/85`}>{stamp(m.at)}</p>
                  </div>
                </li>
              ) : (
                <li data-testid="driver-chat-message" data-role="bot" data-kind={m.kind} className={`flex items-start gap-2 ${gap}`}>
                  {grouped ? (
                    <span className="w-6 shrink-0" />
                  ) : (
                    <span aria-hidden="true" className="mt-0.5 inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-btn bg-brand-tint">
                      <Sparkle size={14} className="text-brand" />
                    </span>
                  )}
                  <div className="flex min-w-0 max-w-full flex-1 flex-col items-start gap-1.5">
                    <span className="sr-only">Assistant said: </span>
                    <div className={`flow-root ${CARD_CLASS} ${TEXT.body}`}>
                      <p className="break-words">{m.text}</p>
                      {m.kind === 'steps' && m.id === lastSteps && trip && (
                        <div className="mt-2">
                          <TripSteps
                            chat
                            trip={trip}
                            request={m.request}
                            onDone={async (said) => {
                              if (!m.request) push(me(said));
                              try {
                                push(...(await askNext('Done. Your transporter and the shipper are told.')));
                              } catch (err) {
                                push(bot(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.'));
                              }
                            }}
                          />
                          <Link href={tripHref(trip.id)} onClick={onNavigate} className={`mt-2 ${optionClass(false)}`}>
                            Open trip details
                          </Link>
                        </div>
                      )}
                    </div>
                    {m.kind === 'notice' && !m.done && (
                      <div role="group" aria-label="Choices" className="flex flex-wrap gap-[5px]">
                        <button type="button" onClick={() => ackNotice(m)} data-testid="notice-ack" className={optionClass(false)}>
                          Acknowledge
                        </button>
                        {m.notice.tripId && (
                          <Link
                            href={tripHref(m.notice.tripId)}
                            onClick={() => {
                              viewNotice(m);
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
              )}
            </Fragment>
          );
        })}
        {thinking && (
          <li className="mt-2.5">
            <TypingBubble label="One moment" />
          </li>
        )}
      </ul>
    </div>
  );
}
