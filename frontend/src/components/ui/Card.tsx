import Link from 'next/link';
import type { HTMLAttributes, ReactNode } from 'react';
import { Icon } from './Icon';

export function Card({ className = '', ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={`rounded-card border border-line bg-surface shadow-card ${className}`} {...rest} />;
}

export interface Crumb {
  label: string;
  href?: string;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  breadcrumbs,
  back,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Trail above the title; the last entry is the current page. */
  breadcrumbs?: Crumb[];
  /** One "back to …" link above the title (use instead of breadcrumbs). */
  back?: { href: string; label: string };
}) {
  return (
    <div>
      {back && (
        <Link
          href={back.href}
          className="-ml-1 mb-1 inline-flex min-h-[24px] items-center gap-1 rounded-md pr-1.5 text-xs font-medium text-ink-muted hover:text-brand-dark touch:min-h-[44px]"
        >
          <Icon name="chevron-left" size={14} />
          {back.label}
        </Link>
      )}
      {breadcrumbs && (
        <nav aria-label="Breadcrumb" className="mb-1">
          <ol className="flex flex-wrap items-center gap-1 text-xs text-ink-muted">
            {breadcrumbs.map((c, i) => (
              <li key={i} className="flex items-center gap-1">
                {i > 0 && <Icon name="chevron-right" size={12} />}
                {c.href ? (
                  <Link href={c.href} className="inline-flex items-center rounded font-medium hover:text-brand-dark touch:min-h-[44px]">
                    {c.label}
                  </Link>
                ) : (
                  <span aria-current="page">{c.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="m-0 text-xl font-[650]">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
  compact = false,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** One muted line, for an empty section inside a page. */
  compact?: boolean;
}) {
  if (compact)
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-sm text-ink-muted">
        <h2 className="text-sm font-medium tracking-normal">{title}</h2>
        {children && <p>{children}</p>}
        {action && <div className="ml-auto">{action}</div>}
      </div>
    );
  return (
    <div className="px-5 py-10 text-center">
      <h2 className="text-base font-semibold">{title}</h2>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-ink-muted">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  const widths = ['60%', '85%', '40%', '70%', '55%'];
  return (
    <div className="flex flex-col gap-2" role="status" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="h-3 animate-pulse rounded bg-line-faint" style={{ width: widths[i % widths.length] }} />
      ))}
    </div>
  );
}
