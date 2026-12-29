'use client';

import { useEffect } from 'react';
import { ChatAvatar, chatRowId, Pill, TONE_CLASS } from '@/components/assistant/ShipmentChatList';
import { TRIP_STATUS_UI } from '@/components/ui/Chip';
import { optionClass } from '@/constants/assistant.styles';
import { dayHeading } from '@/utils/assistant-groups.utils';
import { timeIST } from '@/utils/date.utils';
import { GENERAL, needsAction, unreadIn, type DriverChatTrip, type DriverMsg } from '@/utils/driver-chats.utils';
import type { DriverTrip } from '@/types/driver.types';

/** Today shows the time, anything older the day. */
const shortTime = (iso: string) => (dayHeading(iso) === 'Today' ? timeIST(iso) : dayHeading(iso));

const tone = (t: DriverChatTrip | undefined) => (t?.status ? (TRIP_STATUS_UI[t.status]?.tone ?? 'neutral') : undefined);

interface Props {
  rows: DriverChatTrip[];
  msgs: DriverMsg[];
  details: Record<string, DriverTrip>;
  onOpen: (key: string) => void;
  /** The chat just left: its row takes focus again. */
  leftKey: string | null;
}

/** The same rows as the shipper's and carrier's chat list: General pinned first, then one row per trip. */
export function DriverChatList({ rows, msgs, details, onOpen, leftKey }: Props) {
  useEffect(() => {
    if (leftKey) document.getElementById(chatRowId(leftKey))?.querySelector('button')?.focus();
  }, [leftKey]);

  const row = (key: string, t?: DriverChatTrip) => {
    const last = [...msgs].reverse().find((m) => m.chat === key);
    const unread = unreadIn(key, msgs);
    const waiting = needsAction(key, t, details[key], msgs);
    return (
      <li key={key} id={chatRowId(key)} data-testid="driver-chat-row" data-chat={key} className="relative rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(23,33,43,.04)]">
        {waiting && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-attention" />}
        <button
          type="button"
          onClick={() => onOpen(key)}
          className="flex min-h-[52px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
        >
          <ChatAvatar general={!t} tone={tone(t)} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-1.5">
              <span className="min-w-0 truncate text-[13px] leading-snug text-ink">
                <span className="font-bold">{t ? t.number : 'General'}</span>
                {t?.route && <span className="font-normal text-ink-soft"> · {t.route}</span>}
              </span>
              {last && <span className="ml-auto shrink-0 text-[10.5px] text-ink-muted">{shortTime(last.at)}</span>}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-[12px] leading-snug text-ink-muted">{last?.text ?? ''}</span>
              {unread > 0 && (
                <span role="img" aria-label={`${unread} unread`} data-testid="driver-chat-unread" className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1 text-[10.5px] font-bold text-white">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </span>
            {(t?.label || waiting) && (
              <span className="mt-1 flex flex-wrap items-center gap-1">
                {waiting && <Pill className={TONE_CLASS.action!}>Needs action</Pill>}
                {t?.label && <Pill className={TONE_CLASS[tone(t) ?? 'neutral']!}>{t.label}</Pill>}
              </span>
            )}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div data-testid="driver-chat-list" className="space-y-2">
      <ul aria-label="Pinned">{row(GENERAL)}</ul>
      {rows.length > 0 && (
        <ul aria-label="Trips" className="space-y-1.5">
          {rows.map((t) => row(t.id, t))}
        </ul>
      )}
    </div>
  );
}

/** The bar over one open chat: Back, the trip number, route and status, and its documents. */
export function DriverChatHeader({ trip, onBack, onDocs }: { trip?: DriverChatTrip; onBack: () => void; onDocs?: () => void }) {
  return (
    <div data-testid="driver-chat-header" className="flex min-h-[44px] shrink-0 items-center gap-1.5 border-b border-line bg-white px-1.5 py-1">
      <button
        type="button"
        onClick={onBack}
        data-testid="driver-chat-back"
        aria-label="Back to all chats"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-brand-dark hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
      </button>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[13px] leading-snug text-ink">
          <span className="font-bold">{trip ? trip.number : 'General'}</span>
          {trip?.route && <span className="font-normal text-ink-soft"> · {trip.route}</span>}
        </h3>
        {trip?.label && <Pill className={TONE_CLASS[tone(trip) ?? 'neutral']!}>{trip.label}</Pill>}
      </div>
      {onDocs && (
        <button type="button" data-testid="driver-chat-header-docs" onClick={onDocs} className={`shrink-0 ${optionClass(false)}`}>
          Documents
        </button>
      )}
    </div>
  );
}
