'use client';

import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import type { InsightFeed } from '@/types/intelligence.types';

/**
 * Slim one-line AI insights strip for Home: counts and the top insight title from /insights/feed only.
 * Wraps on phones. Errors stay quiet (muted text). The AI insights page has the list and explanations.
 */
export function AiPreviewCard() {
  const res = useApi<InsightFeed>('/insights/feed');
  const list = res.data?.insights ?? [];
  const critical = list.filter((i) => !i.positive && i.severity === 'CRITICAL').length;
  const top = list[0];
  const muted = res.data && !top ? 'No open insights' : !res.data && res.error ? 'Insights are unavailable right now.' : null;
  return (
    <div className="flex min-h-[48px] flex-wrap items-center gap-x-2 gap-y-0.5 rounded-card border border-line bg-white px-4 py-1">
      <span className="flex shrink-0 items-center gap-2 text-[14px] font-semibold">
        <Sparkle size={16} />
        AI insights
      </span>
      {res.data && list.length > 0 && (
        <span className="shrink-0 text-[13.5px] text-ink-muted">
          · {list.length} insight{list.length === 1 ? '' : 's'}
          {critical > 0 && ` · ${critical} critical`}
        </span>
      )}
      {!res.data && res.loading && <span className="h-3 w-48 animate-pulse rounded bg-[#EEF2F1]" aria-label="Loading insights" role="status" />}
      {muted && <span className="text-[13.5px] text-ink-muted">· {muted}</span>}
      {top && <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium" title={top.title}>— {top.title}</span>}
      <Link
        href="/ai-insights"
        className="ml-auto inline-flex min-h-[44px] shrink-0 items-center text-[13.5px] font-semibold text-brand-dark hover:underline"
      >
        View AI Insights →
      </Link>
    </div>
  );
}
