import Link from 'next/link';
import type { ReactNode } from 'react';
import type { GlyphName, Tint } from '@/components/dashboard/Glyph';
import type { HomeToday } from '@/types/dashboard.types';

const card = 'flex min-w-0 flex-col bg-surface px-4 py-3 focus-visible:-outline-offset-2';
const linkCard = `${card} transition-colors hover:bg-subtle`;

/** One joined strip of four tiles split by hairlines: 2x2 on phones, one row from lg. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Today"
      className="grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line shadow-card lg:grid-cols-4"
    >
      {children}
    </div>
  );
}

/** Label, number, note. Nothing is truncated: a long note wraps. */
function Tile({
  label,
  value,
  note,
  tone,
}: {
  /** Kept for callers; the tiles carry no icon. */
  icon?: GlyphName;
  tint?: Tint;
  label: string;
  value: string;
  note: string;
  tone: 'good' | 'warn' | 'muted';
}) {
  const noteClass = tone === 'good' ? 'text-tone-success' : tone === 'warn' ? 'text-tone-action' : 'text-ink-muted';
  return (
    <>
      <span className="text-xs font-medium text-ink-muted">{label}</span>
      <span className="tabular mt-0.5 text-2xl font-[650]">{value}</span>
      <span className={`text-xs ${noteClass}`}>{note}</span>
    </>
  );
}

/** One Home tile, as a link when `href` is given. The carrier Home uses this so both desks share the same tile. */
export function KpiTile({ href, ...tile }: React.ComponentProps<typeof Tile> & { href?: string }) {
  return href ? (
    <Link href={href} className={linkCard}>
      <Tile {...tile} />
    </Link>
  ) : (
    <div className={card}>
      <Tile {...tile} />
    </div>
  );
}

/**
 * Four live tiles; each is a link to the filtered shipment list (the same rules count and filter, see
 * backend trips/trip-attention.ts). No monthly figures, no comparisons.
 *  - In transit: status IN_TRANSIT. "Moving as expected" = not delayed and not at risk.
 *  - Quotes to award: trips with at least one quote, no carrier awarded and no award approval pending.
 *  - Delayed / at risk: delayed = past ETA and not delivered; at risk = in transit, due within 6 h.
 *    Missing tracking updates are a separate exception, not a delay.
 *  - PODs to review: delivered shipments whose carrier has uploaded the POD and you have not reviewed it.
 */
export function HomeKpis({ t }: { t: HomeToday }) {
  const late = t.delayed + t.atRisk;
  return (
    <KpiGrid>
      <Link href="/shipments?view=to_award" className={linkCard}>
        <Tile
          label="Quotes to award"
          value={String(t.toAward)}
          note={t.toAward ? (t.toAwardClosingToday ? `${t.toAwardClosingToday} closing today` : 'Compare and award') : 'Nothing to award'}
          tone={t.toAwardClosingToday ? 'warn' : 'muted'}
        />
      </Link>
      <Link href="/shipments?view=in_transit" className={linkCard}>
        <Tile
          label="In transit"
          value={String(t.inTransit)}
          note={t.inTransit ? `${t.movingAsExpected} moving as expected` : 'Nothing on the road'}
          tone="muted"
        />
      </Link>
      <Link href="/shipments?view=late" className={linkCard}>
        <Tile
          label="Delayed / at risk"
          value={String(late)}
          note={late ? `${t.delayed} delayed, ${t.atRisk} at risk` : 'None late or at risk'}
          tone={late ? 'warn' : 'good'}
        />
      </Link>
      <Link href="/shipments?view=pods_pending" className={linkCard}>
        <Tile
          label="PODs to review"
          value={String(t.podsPending)}
          note={t.podsPending ? 'POD uploaded, waiting for you' : 'All reviewed'}
          tone="muted"
        />
      </Link>
    </KpiGrid>
  );
}
