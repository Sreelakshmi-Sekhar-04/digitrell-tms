'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip, type Tone } from '@/components/ui/Chip';
import { FiguresTable, TARGET_LABEL, TargetLink } from '@/components/dashboard/AiInsightParts';
import type { InsightItem, InsightSeverity, InsightStatus } from '@/types/intelligence.types';
import { Ico } from './InsightCharts';
import { DataTable, Delta } from './IntelligenceParts';

/** Insight cards and history rows for the detected-insight feed (shared by shipper and carrier). */

export const SEVERITY_UI: Record<InsightSeverity, { label: string; tone: Tone; bar: string; rank: number }> = {
  CRITICAL: { label: 'Critical', tone: 'danger', bar: 'bg-tone-danger', rank: 0 },
  HIGH: { label: 'High', tone: 'action', bar: 'bg-attention', rank: 1 },
  MEDIUM: { label: 'Medium', tone: 'neutral', bar: 'bg-[#94A3B8]', rank: 2 },
  LOW: { label: 'Low', tone: 'neutral', bar: 'bg-line-strong', rank: 3 },
};

export const severityOf = (i: InsightItem) =>
  i.positive ? { label: 'Good news', tone: 'success' as Tone, bar: 'bg-tone-success' } : SEVERITY_UI[i.severity];

export const CATEGORY_LABEL: Record<string, string> = {
  'shipment-health': 'Shipment health',
  'carrier-performance': 'Carrier performance',
  financial: 'Money',
  approvals: 'Approvals and exceptions',
  'pod-compliance': 'POD and compliance',
  lanes: 'Lanes',
  trips: 'Trips',
  fleet: 'Fleet',
  compliance: 'Fleet compliance',
  drivers: 'Drivers',
  performance: 'Performance',
};

const STATUS_UI: Record<InsightStatus, { label: string; tone: Tone }> = {
  NEW: { label: 'New', tone: 'progress' },
  RECURRING: { label: 'Recurring', tone: 'action' },
  ACKNOWLEDGED: { label: 'Acknowledged', tone: 'neutral' },
  RESOLVED: { label: 'Resolved', tone: 'success' },
};

export const StatusChip = ({ status }: { status: InsightStatus }) => (
  <Chip tone={STATUS_UI[status].tone}>{STATUS_UI[status].label}</Chip>
);

export const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })
    : '—';

/** Past and current insights with their lifecycle dates. */
export function HistoryTable({
  items,
  onAcknowledge,
  busyId,
}: {
  items: InsightItem[];
  onAcknowledge: (id: string) => void;
  busyId: string | null;
}) {
  return (
    <DataTable
      caption="Insight history"
      head={['Insight', 'Severity', 'Status', 'First seen', 'Last updated', 'Resolved', '']}
      rows={items.map((i) => [
        <span key="t" className="block max-w-[340px]">
          {i.title}
          <span className="block text-[12px] font-normal text-ink-muted">
            {CATEGORY_LABEL[i.category] ?? i.category}
          </span>
        </span>,
        <Chip key="s" tone={severityOf(i).tone}>
          {severityOf(i).label}
        </Chip>,
        <StatusChip key="st" status={i.status} />,
        when(i.firstDetectedAt),
        when(i.lastDetectedAt),
        when(i.resolvedAt),
        i.status === 'NEW' || i.status === 'RECURRING' ? (
          <Button key="a" size="sm" variant="ghost" onClick={() => onAcknowledge(i.id)} loading={busyId === i.id}>
            Acknowledge
          </Button>
        ) : (
          ''
        ),
      ])}
    />
  );
}
const PILL_TONE: Record<string, string> = {
  danger: 'bg-tone-danger-bg text-tone-danger',
  action: 'bg-tone-action-bg text-tone-action',
  success: 'bg-tone-success-bg text-tone-success',
  neutral: 'bg-tone-neutral-bg text-tone-neutral',
};

/** Severity in words plus an icon, so colour is never the only signal. */
function SeverityPill({ item, className = '' }: { item: InsightItem; className?: string }) {
  const sev = severityOf(item);
  const icon = item.positive ? 'trend' : item.severity === 'CRITICAL' || item.severity === 'HIGH' ? 'info' : 'shield';
  return (
    <span
      className={`inline-flex h-7 w-[104px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-semibold ${PILL_TONE[sev.tone] ?? PILL_TONE.neutral} ${className}`}
    >
      <Ico name={icon} size={14} />
      {sev.label}
    </span>
  );
}

type MenuEntry = { label: string; onSelect: () => void; disabled?: boolean; phoneOnly?: boolean };

/** Overflow menu: arrow keys move, Escape closes and returns focus, click outside closes. */
function RowMenu({ title, items }: { title: string; items: MenuEntry[] }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (refocus = true) => {
    setPos(null);
    if (refocus) btn.current?.focus();
  };
  useEffect(() => {
    if (!pos) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const away = (e: Event) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null);
    };
    const hide = () => setPos(null);
    document.addEventListener('mousedown', away);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [pos]);
  const toggle = () => {
    if (pos) return close(false);
    const r = btn.current!.getBoundingClientRect();
    setPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
  };
  const onKey = (e: React.KeyboardEvent) => {
    const els = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const at = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      els[(at + (e.key === 'ArrowDown' ? 1 : els.length - 1)) % els.length]?.focus();
    } else if (e.key === 'Tab') setPos(null);
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!pos}
        aria-label={`More actions: ${title}`}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !pos) {
            e.preventDefault();
            toggle();
          }
        }}
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-white text-ink-soft hover:border-brand hover:text-brand-dark after:absolute after:-inset-x-1.5 after:-inset-y-1.5 after:content-['']"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {pos && (
        <div
          ref={menu}
          role="menu"
          aria-label={`Actions: ${title}`}
          onKeyDown={onKey}
          style={{ position: 'fixed', top: pos.top, right: pos.right }}
          className="z-50 min-w-[180px] rounded-lg border border-line bg-white py-1 shadow-lg"
        >
          {items.map((m) => (
            <button
              key={m.label}
              type="button"
              role="menuitem"
              disabled={m.disabled}
              onClick={() => {
                close();
                m.onSelect();
              }}
              className={`${m.phoneOnly ? 'sm:hidden ' : ''}flex min-h-[44px] w-full items-center px-3 text-left text-[13px] font-semibold text-ink hover:bg-canvas focus:bg-canvas focus:outline-none disabled:opacity-50`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * One dense row of the open-insights list (about 56px): severity pill on a colour bar, title with one line of
 * description, category, then the primary action and one overflow menu (View details, Acknowledge).
 * Rows are separated by dividers; the parent supplies the surrounding card.
 */
export function InsightCard({
  item: i,
  targetHref,
  onAcknowledge,
  onView,
  busy,
}: {
  item: InsightItem;
  targetHref: Record<string, string>;
  onAcknowledge?: (id: string) => void;
  /** Opens the action drawer for this insight. */
  onView?: (i: InsightItem) => void;
  busy?: boolean;
}) {
  const sev = severityOf(i);
  const [open, setOpen] = useState(false);
  const detailsId = `insight-${i.id}`;
  const canAck = onAcknowledge && i.status !== 'ACKNOWLEDGED' && i.status !== 'RESOLVED';
  const category = CATEGORY_LABEL[i.category] ?? i.category;
  const router = useRouter();
  const menuItems: MenuEntry[] = [];
  const href = targetHref[i.target];
  if (i.target !== 'none' && href) {
    menuItems.push({ label: `${TARGET_LABEL[i.target] ?? 'Open'} →`, onSelect: () => router.push(href), phoneOnly: true });
  }
  // The drawer holds the full detail; the inline expand is only the fallback when no drawer is wired.
  if (onView) menuItems.push({ label: 'View details', onSelect: () => onView(i) });
  else menuItems.push({ label: open ? 'Hide details' : 'Show details', onSelect: () => setOpen((o) => !o) });
  if (canAck) {
    menuItems.push({ label: busy ? 'Saving…' : 'Acknowledge', onSelect: () => onAcknowledge(i.id), disabled: busy });
  }
  return (
    <li className="relative border-t border-line-faint first:border-t-0">
      <span className={`absolute inset-y-0 left-0 w-[3px] ${sev.bar}`} aria-hidden="true" />
      <div className="grid min-h-[56px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 pl-4 pr-3 md:grid-cols-[104px_minmax(0,1fr)_auto] md:gap-x-4 lg:grid-cols-[104px_minmax(0,1fr)_140px_auto]">
        <SeverityPill item={i} className="hidden md:inline-flex" />
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <SeverityPill item={i} className="md:hidden" />
            <h3 className="min-w-0 truncate text-[14px] font-bold leading-snug" title={i.title}>
              {i.title}
            </h3>
            {i.status !== 'NEW' && <StatusChip status={i.status} />}
          </div>
          <p className="truncate text-[12.5px] text-ink-muted" title={i.whatHappened}>
            <span className="sr-only">{category}: </span>
            {i.whatHappened}
          </p>
        </div>
        <p className="hidden truncate text-[12px] text-ink-muted lg:block" title={category}>
          {category}
        </p>
        <div className="flex items-center gap-2">
          <TargetLink
            target={i.target}
            label="Open"
            targetHref={targetHref}
            arrow
            className="relative !min-h-[32px] !rounded-lg !px-3 !text-[12.5px] max-sm:hidden after:absolute after:-inset-x-1 after:-inset-y-1.5 after:content-['']"
          />
          <RowMenu title={i.title} items={menuItems} />
        </div>
      </div>
      {open && !onView && (
        <div
          id={detailsId}
          className="mx-4 mb-2 flex flex-col gap-1.5 rounded-lg bg-canvas px-3 py-2 text-[13px] leading-relaxed"
        >
          {i.comparison && (
            <Delta
              cmp={{ current: i.comparison.current, previous: i.comparison.previous }}
              f={i.comparison.unit}
              better={i.comparison.better}
              small
            />
          )}
          <p>
            <span className="font-semibold">Next step: </span>
            <span className="text-ink-soft">{i.recommendation}</span>
          </p>
          <p>
            <span className="font-semibold">Why it matters: </span>
            <span className="text-ink-soft">{i.whyItMatters}</span>
          </p>
          {i.rootCause && (
            <p>
              <span className="font-semibold">Cause in the data: </span>
              <span className="text-ink-soft">{i.rootCause}</span>
            </p>
          )}
          {i.facts.length > 0 && <FiguresTable facts={i.facts} />}
        </div>
      )}
    </li>
  );
}
