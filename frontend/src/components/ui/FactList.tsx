import type { ReactNode } from 'react';

/** Label/value pairs for detail rails: <FactList><Fact label="Truck">…</Fact></FactList>. */
export function FactList({ children, columns = 1, className = '' }: { children: ReactNode; columns?: 1 | 2; className?: string }) {
  return (
    <dl className={`text-sm ${columns === 2 ? 'grid grid-cols-2 gap-x-4 gap-y-3' : 'divide-y divide-line-faint'} ${className}`}>{children}</dl>
  );
}

/** In one column the label sits left of the value; in two columns above it. */
export function Fact({ label, children, className = '', testId }: { label: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className={`[dl.grid_&]:block flex min-w-0 items-baseline justify-between gap-4 py-1.5 [dl.grid_&]:py-0 ${className}`}
    >
      <dt className="shrink-0 text-xs text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium [dl.grid_&]:mt-0.5 [dl.grid_&]:text-left">{children}</dd>
    </div>
  );
}
