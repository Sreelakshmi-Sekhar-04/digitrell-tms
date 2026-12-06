'use client';

import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import type { AiInsight, AiInsightsData } from '@/types/dashboard.types';
import { Card, Skeleton } from '@/components/ui/Card';
import { SEVERITY, Sparkle, TargetLink, sortInsights } from './AiInsightParts';

const ICON_TONE: Record<AiInsight['severity'], string> = {
  act: 'bg-tone-action-bg text-tone-action',
  watch: 'bg-tone-danger-bg text-tone-danger',
  good: 'bg-tone-success-bg text-tone-success',
};

function SeverityIcon({ severity }: { severity: AiInsight['severity'] }) {
  return (
    <span
      title={SEVERITY[severity].label}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${ICON_TONE[severity]}`}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {severity === 'good' ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : severity === 'watch' ? (
          <>
            <path d="M12 4l9 16H3L12 4z" />
            <path d="M12 10v4M12 17.5v.01" />
          </>
        ) : (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7.5v5M12 16v.01" />
          </>
        )}
      </svg>
      <span className="sr-only">{SEVERITY[severity].label}</span>
    </span>
  );
}

/** Compact "important insights" column for Home. Shows the few that matter most; the page has the rest. */
export function AiInsightsPanel({
  endpoint,
  targetHref,
  pageHref,
  max = 2,
}: {
  endpoint: string;
  targetHref: Record<string, string>;
  pageHref: string;
  max?: number;
}) {
  const res = useApi<AiInsightsData>(endpoint);
  const d = res.data;
  if (d && !d.enabled) return null;

  const top = sortInsights(d?.insights ?? []).slice(0, max);

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <Sparkle size={20} />
        <h2 className="text-[15px] font-semibold">AI Insights</h2>
        <Link href={pageHref} className="ml-auto text-[13px] font-semibold text-brand-dark hover:underline">
          View all
        </Link>
      </div>

      {!d && res.loading && <Skeleton lines={3} />}
      {!d && res.error && <p className="text-[13px] text-ink-muted">Insights are unavailable right now.</p>}
      {d?.error && <p className="text-[13px] text-ink-muted">Insights are unavailable right now.</p>}
      {d && !d.error && top.length === 0 && (
        <p className="text-[13px] font-semibold text-tone-success">All clear — nothing needs attention.</p>
      )}

      {top.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {top.map((i) => (
            <li key={i.title} className="flex gap-2.5 py-2.5 first:pt-0 last:pb-0">
              <SeverityIcon severity={i.severity} />
              <div className="flex min-w-0 flex-col items-start gap-0.5">
                <p className="text-sm font-bold leading-snug">{i.title}</p>
                <TargetLink target={i.action.target} label={i.action.label} targetHref={targetHref} variant="text" />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
