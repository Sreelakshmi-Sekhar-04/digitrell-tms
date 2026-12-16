import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';

/** Error card for one Home section that failed on its own, with a retry. */
export function SectionError({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div>
        <h2 className="text-[16px] font-semibold">{title}</h2>
        <p className="text-[13px] text-ink-muted">Couldn&apos;t load this section.</p>
      </div>
      <Button size="sm" variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </Card>
  );
}

/** Loading placeholder with the section's title so the layout does not jump. */
export function SectionSkeleton({ title, lines = 3 }: { title: string; lines?: number }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex min-h-[52px] items-center border-b border-line px-4 py-3">
        <h2 className="text-[16px] font-semibold">{title}</h2>
      </div>
      <div className="px-4 py-3">
        <Skeleton lines={lines} />
      </div>
    </Card>
  );
}

export function SectionCard({
  id,
  title,
  subtitle,
  link,
  footer,
  children,
}: {
  id: string;
  title: string;
  subtitle?: string;
  link?: ReactNode;
  /** Pinned to the bottom of the card so paired cards end level. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex h-full min-w-0 flex-col rounded-card border border-line bg-white">
      <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 id={id} className="text-[16px] font-semibold">
            {title}
          </h2>
          {subtitle && <span className="text-[12.5px] text-ink-muted">{subtitle}</span>}
        </div>
        {link}
      </div>
      {children}
      {footer && <div className="mt-auto flex min-h-[48px] items-center border-t border-line px-4">{footer}</div>}
    </section>
  );
}

/** Priority pill: a word, never colour alone. */
export function PriorityPill({ priority }: { priority: 'urgent' | 'high' | 'normal' }) {
  const cls =
    priority === 'urgent'
      ? 'bg-tone-danger-bg text-tone-danger'
      : priority === 'high'
        ? 'bg-tone-action-bg text-tone-action'
        : 'bg-[#EEF2F1] text-ink-muted';
  return (
    <span className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-semibold ${cls}`}>
      {priority === 'urgent' ? 'Urgent' : priority === 'high' ? 'High' : 'Normal'}
    </span>
  );
}
