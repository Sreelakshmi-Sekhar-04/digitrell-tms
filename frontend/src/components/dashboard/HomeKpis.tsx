import Link from 'next/link';
import type { ReactNode } from 'react';
import { IconTile, type GlyphName, type Tint } from '@/components/dashboard/Glyph';
import type { HomeToday } from '@/types/dashboard.types';

const card =
  'flex h-[88px] min-w-0 items-center gap-3 rounded-card border border-line bg-white px-4 outline-offset-2 transition hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand';

/** The row of four tiles: 2x2 on phones, one row from lg. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return (
    <div role="group" aria-label="Today" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {children}
    </div>
  );
}

/** Compact tile body: icon left; label, value and note stacked the same way in every tile. */
function Tile({
  icon,
  tint,
  label,
  value,
  note,
  tone,
}: {
  icon: GlyphName;
  tint: Tint;
  label: string;
  value: string;
  note: string;
  tone: 'good' | 'warn' | 'muted';
}) {
  const noteClass = tone === 'good' ? 'text-tone-success' : tone === 'warn' ? 'text-tone-action' : 'text-ink-muted';
  return (
    <>
      <span className="hidden shrink-0 sm:block">
        <IconTile name={icon} tint={tint} box={36} size={18} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[13px] font-medium leading-tight text-ink-muted">{label}</span>
        <span className="tabular font-display text-[26px] font-bold leading-[1.15]">{value}</span>
        <span className={`truncate text-xs leading-tight ${noteClass}`} title={note}>
          {note}
        </span>
      </span>
    </>
  );
}

/** One Home tile, as a link when `href` is given. The carrier Home uses this so both desks share the same tile. */
export function KpiTile({ href, ...tile }: React.ComponentProps<typeof Tile> & { href?: string }) {
  return href ? (
    <Link href={href} className={card}>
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
      <Link href="/shipments?view=to_award" className={card}>
        <Tile
          icon="gavel"
          tint="green"
          label="Quotes to award"
          value={String(t.toAward)}
          note={t.toAward ? (t.toAwardClosingToday ? `${t.toAwardClosingToday} closing today` : 'Compare and award') : 'Nothing to award'}
          tone={t.toAwardClosingToday ? 'warn' : 'muted'}
        />
      </Link>
      <Link href="/shipments?view=in_transit" className={card}>
        <Tile
          icon="truck"
          tint="blue"
          label="In transit"
          value={String(t.inTransit)}
          note={t.inTransit ? `${t.movingAsExpected} moving as expected` : 'Nothing on the road'}
          tone="muted"
        />
      </Link>
      <Link href="/shipments?view=late" className={card}>
        <Tile
          icon="alert"
          tint={late ? 'orange' : 'green'}
          label="Delayed / at risk"
          value={String(late)}
          note={late ? `${t.delayed} delayed, ${t.atRisk} at risk` : 'None late or at risk'}
          tone={late ? 'warn' : 'good'}
        />
      </Link>
      <Link href="/shipments?view=pods_pending" className={card}>
        <Tile
          icon="document"
          tint="purple"
          label="PODs to review"
          value={String(t.podsPending)}
          note={t.podsPending ? 'POD uploaded, waiting for you' : 'All reviewed'}
          tone="muted"
        />
      </Link>
    </KpiGrid>
  );
}
