'use client';

import { useEffect, useMemo, type ReactNode } from 'react';
import { TRIP_STATUS_UI } from '@/components/ui/Chip';
import { chatTitle } from '@/utils/assistant-chats.utils';
import { sectionGroups, visibleGroups, type MessageGroup } from '@/utils/assistant-groups.utils';
import type { ChatMessage } from '@/types/assistant.types';

interface Props {
  groups: MessageGroup[];
  /** Search text; the box lives in the popup's bar. */
  q: string;
  onOpen: (key: string) => void;
  /** The chat just left: its row takes focus again. */
  leftKey: string | null;
}

const plain = (s: string) => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const preview = (m: ChatMessage | null) => (m ? plain(m.content) || (m.action ? m.action.title : m.guide ? 'Update' : '') : '');
export const chatRowId = (key: string) => `ag-${key.replace(/[^\w-]/g, '_')}`;

export const TONE_CLASS: Record<string, string> = {
  neutral: 'bg-tone-neutral-bg text-tone-neutral',
  action: 'bg-tone-action-bg text-tone-action',
  progress: 'bg-tone-progress-bg text-tone-progress',
  success: 'bg-tone-success-bg text-tone-success',
  danger: 'bg-tone-danger-bg text-tone-danger',
  billing: 'bg-tone-billing-bg text-tone-billing',
};

/** Today shows the time, anything older the day and month (India time). */
function shortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const tz = { timeZone: 'Asia/Kolkata' } as const;
  const day = (x: Date) => x.toLocaleDateString('en-CA', tz);
  if (day(d) === day(new Date())) return d.toLocaleTimeString('en-IN', { ...tz, hour: 'numeric', minute: '2-digit', hour12: true });
  return d.toLocaleDateString('en-IN', { ...tz, day: 'numeric', month: 'short' });
}

export function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`inline-flex h-[18px] items-center rounded-full px-2 text-[10.5px] font-semibold leading-none ${className}`}>{children}</span>;
}

/** Round icon at the left of a row: a chat bubble for General, a truck tinted by status for a shipment. */
export function ChatAvatar({ general, tone }: { general: boolean; tone?: string }) {
  const cls = general ? 'bg-brand text-white' : tone ? TONE_CLASS[tone] : 'bg-brand-tint text-brand-dark';
  return (
    <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${cls}`}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {general ? (
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
        ) : (
          <>
            <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" />
            <circle cx="7.5" cy="17.5" r="1.8" />
            <circle cx="17" cy="17.5" r="1.8" />
          </>
        )}
      </svg>
    </span>
  );
}

function Row({ g, onOpen }: { g: MessageGroup; onOpen: (key: string) => void }) {
  const status = g.meta.status ? TRIP_STATUS_UI[g.meta.status] : null;
  return (
    <li
      id={chatRowId(g.key)}
      data-testid="assistant-group"
      data-group={g.key}
      className="relative rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(23,33,43,.04)]"
    >
      {g.needsAction && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-attention" />}
      <button
        type="button"
        onClick={() => onOpen(g.key)}
        className="flex min-h-[52px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      >
        <ChatAvatar general={g.general} tone={status?.tone} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="min-w-0 truncate text-[13px] leading-snug text-ink">
              <span className="font-bold">{chatTitle(g)}</span>
              {g.meta.route && <span className="font-normal text-ink-soft"> · {g.meta.route}</span>}
            </span>
            {g.lastAt && <span className="ml-auto shrink-0 text-[10.5px] text-ink-muted">{shortTime(g.lastAt)}</span>}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-[12px] leading-snug text-ink-muted">{g.last ? preview(g.last) : ''}</span>
            {g.unread > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1 text-[10.5px] font-bold text-white" role="img" aria-label={`${g.unread} unread`} data-testid="assistant-group-unread">
                {g.unread > 9 ? '9+' : g.unread}
              </span>
            )}
          </span>
          {(g.meta.status || g.needsAction) && (
            <span className="mt-1 flex flex-wrap items-center gap-1">
              {g.needsAction && <Pill className={TONE_CLASS.action!}>Needs action</Pill>}
              {g.meta.status && <Pill className={TONE_CLASS[status?.tone ?? 'neutral']!}>{status?.label ?? g.meta.status}</Pill>}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** The chat list: General pinned first, then one row per shipment under day headings. */
export function ShipmentChatList({ groups, q, onOpen, leftKey }: Props) {
  const shown = useMemo(() => visibleGroups(groups, q), [groups, q]);
  // General is a chat you can always write to, so it has its row even while empty (but a search can hide it).
  const general = q.trim() ? shown.find((g) => g.general) : groups.find((g) => g.general);
  const sections = useMemo(() => sectionGroups(shown.filter((g) => !g.general)), [shown]);

  useEffect(() => {
    if (leftKey) document.getElementById(chatRowId(leftKey))?.querySelector('button')?.focus();
  }, [leftKey]);

  return (
    <div data-testid="assistant-groups" className="space-y-2">
      {general && (
        <ul aria-label="Pinned">
          <Row g={general} onOpen={onOpen} />
        </ul>
      )}
      {!general && shown.length === 0 && (
        <p role="status" className="px-1 py-8 text-center text-xs text-ink-muted">
          No shipments match. Clear the search to see all.
        </p>
      )}
      {sections.map((sec) => (
        <section key={sec.day || 'none'} aria-label={sec.heading} data-testid="assistant-group-day">
          <h3 className="my-1.5 text-center text-[11.5px] font-medium leading-snug text-ink-muted">{sec.heading}</h3>
          <ul className="space-y-1.5">
            {sec.groups.map((g) => (
              <Row key={g.key} g={g} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
