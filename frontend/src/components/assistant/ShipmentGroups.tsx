'use client';

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { TRIP_STATUS_UI } from '@/components/ui/Chip';
import { visibleGroups, type MessageGroup } from '@/utils/assistant-groups.utils';
import type { ChatMessage } from '@/types/assistant.types';

interface Props {
  groups: MessageGroup[];
  /** Search text; the box lives in the chat header. */
  q: string;
  onQuery: (q: string) => void;
  /** Renders one message exactly as the timeline does (MessageBubble, cards, buttons). */
  renderMessage: (m: ChatMessage, prev: ChatMessage | undefined) => ReactNode;
  /** Opens and scrolls to this group (the nonce makes the same group work twice). */
  focus: { key: string; n: number } | null;
  /** The reader has this group open: its unread count resets. */
  onSeen: (key: string) => void;
}

const plain = (s: string) => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const preview = (m: ChatMessage | null) => (m ? plain(m.content) || (m.action ? m.action.title : m.guide ? 'Update' : '') : '');
const cssId = (key: string) => `ag-${key.replace(/[^\w-]/g, '_')}`;

const TONE_CLASS: Record<string, string> = {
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

function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`inline-flex h-[18px] items-center rounded-full px-2 text-[10.5px] font-semibold leading-none ${className}`}>{children}</span>;
}

/** Round icon at the left of a row: a chat bubble for General, a truck tinted by status for a shipment. */
function Avatar({ general, tone }: { general: boolean; tone?: string }) {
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

/** The open group's label and Collapse, floating at the top only once the card's own header has scrolled out of view. */
function StickyBar({ headerId, label, onCollapse }: { headerId: string; label: string; onCollapse: () => void }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const el = document.getElementById(headerId);
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setGone(!e!.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [headerId]);
  return (
    <div className="sticky top-0 z-[5] h-0">
      {gone && (
        <div className="ag-open absolute inset-x-0 top-0 flex items-center gap-2 border-b border-line-faint bg-brand-soft/95 px-2.5 py-1 backdrop-blur">
          <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-brand-dark">{label}</span>
          <button
            type="button"
            onClick={onCollapse}
            className="inline-flex h-6 shrink-0 items-center rounded-full px-2 text-[11px] font-semibold text-brand-dark hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-8"
          >
            Collapse
          </button>
        </div>
      )}
    </div>
  );
}

/** The By shipment view: General pinned first, then one collapsible card per shipment. */
export function ShipmentGroups({ groups, q, onQuery, renderMessage, focus, onSeen }: Props) {
  // The reader's own open/closed choice; absent = the default (open when something new is in it).
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const shown = useMemo(() => visibleGroups(groups, q), [groups, q]);
  const isOpen = (g: MessageGroup) => open[g.key] ?? g.unread > 0;

  // A group that is open has been read.
  useEffect(() => {
    for (const g of groups) if (g.unread > 0 && (open[g.key] ?? true)) onSeen(g.key);
  }, [groups, open, onSeen]);

  useEffect(() => {
    if (!focus) return;
    onQuery('');
    setOpen((o) => ({ ...o, [focus.key]: true }));
    const t = setTimeout(() => document.getElementById(cssId(focus.key))?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    return () => clearTimeout(t);
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div data-testid="assistant-groups">
      {shown.length === 0 ? (
        <p role="status" className="px-1 py-8 text-center text-xs text-ink-muted">
          {groups.every((g) => g.messages.length === 0) ? 'Nothing here yet.' : 'No shipments match. Clear the search to see all.'}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {shown.map((g) => {
            const expanded = isOpen(g);
            const panelId = `${cssId(g.key)}-panel`;
            const status = g.meta.status ? TRIP_STATUS_UI[g.meta.status] : null;
            const title = g.general ? 'General' : (g.meta.number ?? 'Shipment');
            const unread = g.unread > 0 && !expanded;
            return (
              <li
                key={g.key}
                id={cssId(g.key)}
                data-testid="assistant-group"
                data-group={g.key}
                className={`relative scroll-mt-24 rounded-xl border bg-white shadow-[0_1px_2px_rgba(23,33,43,.04)] ${expanded ? 'border-brand/40' : 'border-line'}`}
              >
                {g.needsAction && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-attention" />}
                <button
                  type="button"
                  id={`${cssId(g.key)}-head`}
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => setOpen((o) => ({ ...o, [g.key]: !expanded }))}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
                >
                  <Avatar general={g.general} tone={status?.tone} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5">
                      <span className="min-w-0 truncate text-[13px] leading-snug text-ink">
                        <span className="font-bold">{title}</span>
                        {g.meta.route && <span className="font-normal text-ink-soft"> · {g.meta.route}</span>}
                      </span>
                      {g.lastAt && <span className="ml-auto shrink-0 text-[10.5px] text-ink-muted">{shortTime(g.lastAt)}</span>}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-[12px] leading-snug text-ink-muted">{g.last ? preview(g.last) : ''}</span>
                      {unread && (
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
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}>
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                {expanded && (
                  <div id={panelId} role="region" aria-label={`${title} messages`} className="ag-open border-t border-line-faint">
                    <StickyBar headerId={`${cssId(g.key)}-head`} label={`${title}${g.meta.route ? ` · ${g.meta.route}` : ''}`} onCollapse={() => setOpen((o) => ({ ...o, [g.key]: false }))} />
                    <ul className="ml-4 mr-1 flex flex-col border-l-2 border-brand-tint py-1.5 pl-1.5">
                      {g.messages.map((m, i) => (
                        <Fragment key={m.id}>{renderMessage(m, g.messages[i - 1])}</Fragment>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
