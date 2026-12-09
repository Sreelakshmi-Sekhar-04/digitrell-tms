'use client';

import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { Card, Skeleton } from '@/components/ui/Card';
import { IconTile, type GlyphName, type Tint } from '@/components/dashboard/Glyph';
import { severityOf } from '@/components/insights/InsightFeedParts';
import type { InsightFeed, InsightItem } from '@/types/intelligence.types';
import { Sparkle, TargetLink } from './AiInsightParts';

/** Icon and tint per insight: red alert for critical, orange clock for high, grey for the rest, green for good news. */
const look = (i: InsightItem): { icon: GlyphName; tint: Tint } =>
  i.positive
    ? { icon: 'percent', tint: 'green' }
    : i.severity === 'CRITICAL'
      ? { icon: 'alert', tint: 'red' }
      : i.severity === 'HIGH'
        ? { icon: 'clock', tint: 'orange' }
        : { icon: 'clock', tint: 'blue' };

/**
 * Compact AI insights preview for Home: the 3 most important open insights (problems by severity, good news
 * last), each with a short explanation and where to act. The AI insights page has the rest.
 */
export function AiInsightsPanel({
  endpoint,
  targetHref,
  pageHref,
  max = 3,
}: {
  /** `/insights/feed` or `/carrier/insights/feed`. */
  endpoint: string;
  targetHref: Record<string, string>;
  pageHref: string;
  max?: number;
}) {
  const res = useApi<InsightFeed>(endpoint);
  const d = res.data;
  const top = (d?.insights ?? []).slice(0, max);

  return (
    <Card className="p-0">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3.5">
        <Sparkle size={20} />
        <h2 className="text-[17px] font-semibold">AI insights</h2>
        <Link href={pageHref} className="ml-auto text-[13.5px] font-semibold text-brand-dark hover:underline">
          View all
        </Link>
      </div>

      <div className="px-4 py-3">
        {!d && res.loading && <Skeleton lines={3} />}
        {!d && res.error && <p className="text-[13px] text-ink-muted">Insights are unavailable right now.</p>}
        {d && top.length === 0 && (
          <p className="text-[13px]">
            <span className="font-semibold text-tone-success">All clear.</span>{' '}
            <span className="text-ink-muted">No open issues in your data.</span>
          </p>
        )}

        {top.length > 0 && (
          <ul className="flex flex-col divide-y divide-line">
            {top.map((i) => {
              const l = look(i);
              return (
                <li key={i.id} className="flex gap-3 py-3 first:pt-1 last:pb-1">
                  <IconTile name={l.icon} tint={l.tint} box={34} size={18} />
                  <div className="flex min-w-0 flex-col items-start gap-1">
                    <p className="text-[14.5px] font-semibold leading-snug">
                      <span className="sr-only">{severityOf(i).label}: </span>
                      {i.title}
                    </p>
                    <p className="line-clamp-2 text-[13px] leading-snug text-ink-muted">{i.whatHappened}</p>
                    {targetHref[i.target] && (
                      <span className="inline-flex items-center gap-1">
                        <TargetLink target={i.target} label="Open" targetHref={targetHref} variant="text" />
                        <span aria-hidden="true" className="text-brand-dark">
                          →
                        </span>
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
