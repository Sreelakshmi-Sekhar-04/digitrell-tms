import Link from 'next/link';
import type { ReactNode } from 'react';
import { IconTile, type GlyphName, type Tint } from '@/components/dashboard/Glyph';

/** Home stat tile: tinted icon, label, big number, small note. Same on both desks. */
export function Stat({
  label,
  value,
  note,
  tone,
  icon,
  tint = 'teal',
  extra,
  large,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: 'good' | 'warn' | 'muted';
  icon?: GlyphName;
  tint?: Tint;
  extra?: ReactNode;
  /** Home tiles: more padding and a bigger number. */
  large?: boolean;
}) {
  const noteClass = tone === 'good' ? 'text-tone-success' : tone === 'warn' ? 'text-tone-action' : 'text-ink-muted';
  return (
    <div className={`h-full rounded-xl border border-line bg-white ${large ? 'px-5 py-4' : 'px-3.5 py-3'}`}>
      <div className="flex items-center gap-2">
        {icon && <IconTile name={icon} tint={tint} box={large ? 34 : 26} size={large ? 18 : 15} />}
        <div
          className={`min-w-0 leading-tight text-ink-muted ${large ? 'text-[13.5px] font-medium' : 'text-[12.5px]'}`}
        >
          {label}
        </div>
      </div>
      <div
        className={`tabular font-display font-bold leading-tight ${large ? 'mt-3 text-[28px]' : 'mt-1.5 text-[20px]'}`}
      >
        {value}
      </div>
      {note && (
        <div className={`mt-0.5 truncate text-xs ${noteClass}`} title={note}>
          {note}
        </div>
      )}
      {extra && <div className="mt-0.5">{extra}</div>}
    </div>
  );
}

/** The row of four tiles: one row on xl, 2x2 below. */
export function StatGrid({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {children}
    </div>
  );
}

/** Section heading: 18px semibold, optional link on the right. */
export function SectionHead({
  id,
  title,
  href,
  linkLabel,
}: {
  id?: string;
  title: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {href && linkLabel && (
        <Link href={href} className="text-[13px] font-semibold text-brand-dark hover:underline">
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

/** Slim empty state: one small muted row in a card. */
export function ClearRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-card border border-line bg-white px-4 py-3 text-[13px] text-ink-muted">
      <span className="font-semibold text-ink">{title}</span> — {children}
    </div>
  );
}
