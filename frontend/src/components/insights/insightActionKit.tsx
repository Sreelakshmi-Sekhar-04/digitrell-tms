'use client';

import { useState, type ComponentType, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import type { CarrierIntelligence, InsightItem, ShipperIntelligence } from '@/types/intelligence.types';

export const rowBtn =
  'inline-flex min-h-[36px] touch:min-h-[44px] items-center justify-center whitespace-nowrap rounded-btn border border-line-strong bg-surface px-3 text-sm font-semibold hover:bg-brand-soft';

export interface Ctx {
  /** Runs a change: shows a toast, reloads the page data and tells the shell approvals changed. */
  act: (key: string, fn: () => Promise<unknown>, ok: string) => Promise<void>;
  busy: string | null;
  /** Keys of the steps already done in this session. */
  done: ReadonlySet<string>;
}

/** An inline confirm step: the change only happens when the person presses the confirm button. */
export function Confirm({
  text,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  reason,
}: {
  text: string;
  confirmLabel: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  busy: boolean;
  /** When set, a reason is required (and sent). */
  reason?: { label: string };
}) {
  const [r, setR] = useState('');
  const missing = !!reason && !r.trim();
  return (
    <div
      role="group"
      aria-label="Confirm"
      className="mt-2 flex flex-col gap-2 rounded-btn bg-tone-action-bg px-3 py-2.5 text-sm"
    >
      <p className="font-semibold text-tone-action-ink">{text}</p>
      {reason && (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium">{reason.label}</span>
          <input
            value={r}
            maxLength={200}
            onChange={(e) => setR(e.target.value)}
            className="h-11 rounded-btn border border-line-strong bg-surface px-3 text-sm"
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={busy} disabled={missing} onClick={() => onConfirm(r.trim())}>
          {confirmLabel}
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel} disabled={busy}>
          Not now
        </Button>
      </div>
    </div>
  );
}

/** One affected item: what it is, then its actions, then an optional confirm step. */
export function ItemRow({
  title,
  sub,
  actions,
  confirm,
  done,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions: ReactNode;
  confirm?: ReactNode;
  /** The action on this item has been done in this session. */
  done?: boolean;
}) {
  return (
    <li className={`rounded-btn border px-3 py-2.5 ${done ? 'border-tone-success-line bg-tone-success-bg' : 'border-line bg-surface'}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden="true"
          className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 text-xs text-white ${done ? 'border-tone-success bg-tone-success' : 'border-line-strong'}`}
        >
          {done ? '✓' : ''}
        </span>
        <div className="mr-auto min-w-0 flex-1 basis-[200px]">
          <p className="text-sm font-semibold">{title}</p>
          {sub && <p className="text-xs text-ink-muted">{done ? 'Done in this session' : sub}</p>}
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      {confirm}
    </li>
  );
}

export const List = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul aria-label={label} className="m-0 flex list-none flex-col gap-2 p-0">
    {children}
  </ul>
);
export const Note = ({ children }: { children: ReactNode }) => <p className="text-sm text-ink-muted">{children}</p>;

/**
 * What an action step receives. Each insight code maps to a list of steps in the registry of its side
 * (shipperActions.tsx, carrierActions.tsx); the drawer renders them under "Recommended fix". A step is a card with
 * one button, a confirm for anything that sends, approves or spends (use Confirm), and runs the change through
 * ctx.act so the toast, the green check and the feed reload are the same everywhere.
 */
export interface ActionProps {
  item: InsightItem;
  intel: ShipperIntelligence | CarrierIntelligence | null;
  ctx: Ctx;
}
export type ActionStep = ComponentType<ActionProps>;
export type ActionRegistry = Record<string, ActionStep[]>;
