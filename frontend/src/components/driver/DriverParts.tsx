'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Page heading: the phone top bar already shows the title, so below a laptop it is only for screen readers. */
export function PageTitle({ children, subtitle }: { children: ReactNode; subtitle?: string }) {
  return (
    <div className="sr-only lg:not-sr-only lg:mb-6">
      <h1 className="text-2xl font-bold">{children}</h1>
      {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
    </div>
  );
}

/** A number with its label: the summary tiles on Earnings and Expenses. */
export function StatTile({ label, value, tone = '', hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-card border border-line bg-white p-3 lg:p-4">
      <div className="text-xs font-semibold text-ink-muted">{label}</div>
      <div className={`mt-0.5 truncate font-display text-[20px] font-bold lg:text-[26px] ${tone}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-ink-muted">{hint}</div>}
    </div>
  );
}

/** Small heading above a block. */
export const SectionLabel = ({ children, id }: { children: ReactNode; id?: string }) => (
  <h2 id={id} className="mb-2 text-[13px] font-bold uppercase tracking-wide text-ink-muted">
    {children}
  </h2>
);

export const TH = 'px-3 py-2.5 text-left text-xs font-bold uppercase tracking-wide text-ink-muted';
export const TD = 'px-3 py-3 align-middle text-sm';

/** Table frame shared by Earnings, Settlements, History and Expenses on tablet and laptop. */
export function DataTable({ label, head, right = [], children }: { label: string; head: string[]; right?: number[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-white">
      <table className="w-full min-w-[560px] border-collapse">
        <caption className="sr-only">{label}</caption>
        <thead className="border-b border-line bg-brand-soft">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={`${TH} ${right.includes(i) ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-faint">{children}</tbody>
      </table>
    </div>
  );
}

/**
 * A bottom sheet on a phone (a dialog that slides up from the bottom, Esc or the backdrop closes it, focus goes inside).
 * Used for the "Add expense" form so the list stays behind it.
 */
export function BottomSheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => ref.current?.querySelector<HTMLElement>('select, input, button')?.focus(), 30);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-[rgba(23,33,43,.4)]" onClick={onClose} aria-hidden="true" />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="sheet-title" className="relative flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-float">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id="sheet-title" className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">{children}</div>
      </div>
    </div>
  );
}
