'use client';

import type { ReactNode } from 'react';
import { Glyph, IconTile, type GlyphName, type Tint } from '@/components/dashboard/Glyph';
import { rupees } from '@/utils/format.utils';

/**
 * Charts and cards of the redesigned AI insights page. Hand-rolled SVG, no chart library. Every chart carries a
 * screen-reader table, and meaning never rests on colour alone: values are printed, deltas carry an arrow and sign.
 */

/** ₹7.8L / ₹1.2Cr for chart labels; plain rupees below a lakh. */
export const compactRupees = (n: number | null | undefined) => {
  if (n == null) return '—';
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 1 })}Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 1 })}L`;
  return rupees(n);
};

/** Small stroke icons the shared Glyph set does not have. */
const ICONS = {
  calendar: <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />,
  refresh: <path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5" />,
  bars: <path d="M5 20V10M12 20V4M19 20v-7" />,
  trend: <path d="M3 17l6-6 4 4 8-9M15 6h6v6" />,
  donut: (
    <>
      <path d="M12 3a9 9 0 1 0 9 9" />
      <path d="M12 3v9h9" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  pin: (
    <>
      <path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  shield: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8v.01" />
    </>
  ),
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  wrench: <path d="M14 6a4 4 0 0 0-5 5L3 17l4 4 6-6a4 4 0 0 0 5-5l-3 3-3-1-1-3z" />,
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof ICONS;

export function Ico({ name, size = 16, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {ICONS[name]}
    </svg>
  );
}

/** White card with a small icon and a title (chart cards and tables). */
export function ChartCard({
  title,
  icon,
  children,
  legend,
}: {
  title: string;
  icon: IconName;
  children: ReactNode;
  legend?: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Ico name={icon} size={16} className="text-brand" />
        <h2 className="text-base font-semibold">{title}</h2>
        {legend && <span className="ml-auto">{legend}</span>}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="py-6 text-center text-sm text-ink-muted">{children}</p>
);

/** Screen-reader copy of a chart's figures. */
function SrTable({ caption, rows }: { caption: string; rows: [string, string][] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th scope="row">{k}</th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------- KPI card ----------

type Cmp = { current: number | null; previous: number | null };

/** "▲ +12% vs last month" (or "+4 pp" for percentages). Arrow and sign carry the direction; colour the good or bad. */
function DeltaLine({ cmp, pct, better = 'up', vs }: { cmp: Cmp; pct?: boolean; better?: 'up' | 'down'; vs: string }) {
  const { current: c, previous: p } = cmp;
  if (c == null || p == null) return <span className="text-xs text-ink-muted">No earlier figure</span>;
  const diff = c - p;
  if (diff === 0) return <span className="text-xs text-ink-muted">No change vs {vs}</span>;
  const text = pct
    ? `${diff > 0 ? '+' : '−'}${Math.abs(Math.round(diff * 10) / 10)} pp`
    : p === 0
      ? `${diff > 0 ? '+' : '−'}${Math.abs(Math.round(diff))}`
      : `${diff > 0 ? '+' : '−'}${Math.abs(Math.round((diff / p) * 100))}%`;
  const good = diff > 0 === (better === 'up');
  return (
    <span className={`text-xs font-semibold ${good ? 'text-tone-success' : 'text-tone-danger'}`}>
      <span aria-hidden="true">{diff > 0 ? '▲' : '▼'} </span>
      <span className="sr-only">{diff > 0 ? 'Up ' : 'Down '}</span>
      {text} <span className="font-normal text-ink-muted">vs {vs}</span>
    </span>
  );
}

/** Soft area sparkline for a KPI card. Values are read out for screen readers. */
function Spark({ data, tone, label }: { data: (number | null)[]; tone: 'teal' | 'red'; label: string }) {
  const pts = data.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  if (pts.length < 2) return null;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  const span = hi - lo || 1;
  const x = (i: number) => 2 + (i / Math.max(1, data.length - 1)) * 86;
  const y = (v: number) => (hi === lo ? 22 : 40 - ((v - lo) / span) * 32);
  const line = pts.map((p, n) => `${n ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts[pts.length - 1]!.i).toFixed(1)},46 L${x(pts[0]!.i).toFixed(1)},46 Z`;
  const color = 'currentColor';
  return (
    <svg
      viewBox="0 0 90 48"
      role="img"
      aria-label={`${label}: ${data.map((v) => v ?? 'none').join(', ')}`}
      className={`h-12 w-[88px] shrink-0 ${tone === 'red' ? 'text-tone-danger' : 'text-brand'}`}
    >
      <path d={area} fill={color} opacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function KpiCard({
  icon,
  tint,
  label,
  value,
  cmp,
  pct,
  better = 'up',
  vs,
  spark,
  sparkTone = 'teal',
  note,
}: {
  icon: GlyphName;
  tint: Tint;
  label: string;
  value: string;
  cmp?: Cmp;
  pct?: boolean;
  better?: 'up' | 'down';
  vs: string;
  spark?: (number | null)[];
  sparkTone?: 'teal' | 'red';
  note?: ReactNode;
}) {
  return (
    <div className="flex min-h-[100px] min-w-0 items-center justify-between gap-2 rounded-card border border-line bg-surface px-3.5 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2">
          <IconTile name={icon} tint={tint} box={30} size={16} />
          <span className="truncate text-xs font-medium text-ink-muted">{label}</span>
        </div>
        <span className="tabular font-display text-2xl font-bold leading-none">{value}</span>
        {cmp ? <DeltaLine cmp={cmp} pct={pct} better={better} vs={vs} /> : note}
      </div>
      {spark && <Spark data={spark} tone={sparkTone} label={`${label} trend`} />}
    </div>
  );
}

// ---------- Bar and line trends ----------

const W = 360;
const H = 190;
const PAD = { l: 34, r: 8, t: 26, b: 22 };

/** Round the top of the axis up to a tidy figure. */
const niceMax = (m: number) => {
  if (m <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(m));
  const n = m / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
};

/** A callout bubble above a point, kept inside the plot. */
function Bubble({ x, y, text }: { x: number; y: number; text: string }) {
  const w = text.length * 6.4 + 14;
  const bx = Math.min(W - PAD.r - w, Math.max(PAD.l, x - w / 2));
  return (
    <g aria-hidden="true">
      <rect x={bx} y={y - 24} width={w} height={18} rx={5} className="fill-ink" />
      <text x={bx + w / 2} y={y - 11.5} textAnchor="middle" fontSize="10.5" fontWeight="700" className="fill-surface">
        {text}
      </text>
    </g>
  );
}

export function BarTrend({
  caption,
  data,
  format = (v) => v.toLocaleString('en-IN'),
}: {
  caption: string;
  data: { label: string; value: number | null }[];
  format?: (v: number) => string;
}) {
  if (data.every((d) => !d.value)) return <Empty>No figures in these months yet.</Empty>;
  const max = niceMax(Math.max(...data.map((d) => d.value ?? 0)));
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const slot = iw / data.length;
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const last = data.length - 1;
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" aria-hidden="true">
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={y(t)}
              y2={y(t)}
              className="stroke-line"
              strokeDasharray={t ? '3 3' : undefined}
            />
            <text x={PAD.l - 5} y={y(t) + 3.5} textAnchor="end" fontSize="9.5" className="fill-ink-muted">
              {format(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.l + slot * i + slot / 2;
          const bw = Math.min(18, slot * 0.62);
          const v = d.value ?? 0;
          return (
            <g key={d.label + i}>
              <rect
                x={cx - bw / 2}
                y={y(v)}
                width={bw}
                height={Math.max(0, PAD.t + ih - y(v))}
                rx={3}
                className={i === last ? 'fill-brand-dark' : 'fill-brand/40'}
              />
              <text x={cx} y={H - 7} textAnchor="middle" fontSize="9" className="fill-ink-muted">
                {d.label}
              </text>
            </g>
          );
        })}
        {data[last]?.value != null && (
          <Bubble x={PAD.l + slot * last + slot / 2} y={y(data[last]!.value!)} text={format(data[last]!.value!)} />
        )}
      </svg>
      <SrTable caption={caption} rows={data.map((d) => [d.label, d.value == null ? 'no figure' : format(d.value)])} />
    </figure>
  );
}

export function LineTrend({
  caption,
  data,
  format,
  axisFormat,
  target,
  domain,
}: {
  caption: string;
  data: { label: string; value: number | null }[];
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  /** A dashed reference line (for example 95% on-time). */
  target?: number;
  /** Fixed y-range; otherwise 0 to a tidy maximum. */
  domain?: [number, number];
}) {
  const vals = data.map((d) => d.value).filter((v): v is number => v != null);
  if (!vals.length) return <Empty>No figures in these months yet.</Empty>;
  const [lo, hi] = domain ?? [0, niceMax(Math.max(...vals))];
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => PAD.t + ih - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * ih;
  const pts = data
    .map((d, i) => ({ d, i }))
    .filter((p): p is { d: { label: string; value: number }; i: number } => p.d.value != null);
  const line = pts.map((p, n) => `${n ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.d.value).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts[pts.length - 1]!.i).toFixed(1)},${PAD.t + ih} L${x(pts[0]!.i).toFixed(1)},${PAD.t + ih} Z`;
  const ticks = [0, 1, 2, 3, 4].map((i) => lo + ((hi - lo) / 4) * i);
  const ax = axisFormat ?? format;
  const lastPt = pts[pts.length - 1]!;
  const step = data.length > 8 ? 2 : 1;
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full text-brand" aria-hidden="true">
        <defs>
          <linearGradient id={`fill-${caption.length}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-line" strokeDasharray="3 3" />
            <text x={PAD.l - 5} y={y(t) + 3.5} textAnchor="end" fontSize="9.5" className="fill-ink-muted">
              {ax(t)}
            </text>
          </g>
        ))}
        {target != null && (
          <line
            x1={PAD.l}
            x2={W - PAD.r}
            y1={y(target)}
            y2={y(target)}
            className="stroke-ink-muted"
            strokeWidth="1.2"
            strokeDasharray="5 4"
          />
        )}
        <path d={area} fill={`url(#fill-${caption.length})`} />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p) => (
          <circle
            key={p.i}
            cx={x(p.i)}
            cy={y(p.d.value)}
            r={p.i === lastPt.i ? 4 : 2.6}
            className="fill-surface"
            stroke="currentColor"
            strokeWidth="1.8"
          />
        ))}
        {data.map((d, i) =>
          i % step === 0 || i === data.length - 1 ? (
            <text key={d.label + i} x={x(i)} y={H - 7} textAnchor="middle" fontSize="9" className="fill-ink-muted">
              {d.label}
            </text>
          ) : null,
        )}
        <Bubble x={x(lastPt.i)} y={y(lastPt.d.value)} text={format(lastPt.d.value)} />
      </svg>
      <SrTable
        caption={target != null ? `${caption} Target ${format(target)}.` : caption}
        rows={data.map((d) => [d.label, d.value == null ? 'no figure' : format(d.value)])}
      />
    </figure>
  );
}

// ---------- Donut, horizontal bars, small table ----------

export interface DonutPart {
  label: string;
  value: number;
  /** A text colour class, e.g. "text-tone-success". */
  color: string;
}

export function Donut({
  caption,
  parts,
  centre,
  unit,
}: {
  caption: string;
  parts: DonutPart[];
  centre: number;
  unit: string;
}) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return <Empty>Nothing to show for this period.</Empty>;
  const R = 46;
  const C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <figure className="m-0 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
      <svg viewBox="0 0 120 120" className="h-[132px] w-[132px] shrink-0" aria-hidden="true">
        <circle cx="60" cy="60" r={R} fill="none" className="stroke-line-faint" strokeWidth="16" />
        {parts
          .filter((p) => p.value > 0)
          .map((p) => {
            const len = (p.value / total) * C;
            const el = (
              <circle
                key={p.label}
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke="currentColor"
                className={p.color}
                strokeWidth="16"
                strokeDasharray={`${Math.max(0, len - (parts.length > 1 ? 1.5 : 0))} ${C}`}
                strokeDashoffset={-acc}
                transform="rotate(-90 60 60)"
              />
            );
            acc += len;
            return el;
          })}
        <text x="60" y="60" textAnchor="middle" fontSize="22" fontWeight="700" className="fill-ink">
          {centre.toLocaleString('en-IN')}
        </text>
        <text x="60" y="76" textAnchor="middle" fontSize="9.5" className="fill-ink-muted">
          {unit}
        </text>
      </svg>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-xs">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full bg-current ${p.color}`} />
            <span className="text-ink-soft">{p.label}</span>
            <span className="tabular ml-auto pl-3 font-semibold">
              {p.value.toLocaleString('en-IN')}{' '}
              <span className="font-normal text-ink-muted">({Math.round((p.value / total) * 100)}%)</span>
            </span>
          </li>
        ))}
      </ul>
      <SrTable caption={caption} rows={parts.map((p) => [p.label, `${p.value} of ${total}`])} />
    </figure>
  );
}

/** Horizontal bars: name on the left, value on the right. */
export function HBarList({
  caption,
  rows,
  max = 100,
}: {
  caption: string;
  rows: { label: string; value: number | null; text: string }[];
  max?: number;
}) {
  if (!rows.length) return <Empty>No deliveries to compare yet.</Empty>;
  return (
    <ul aria-label={caption} className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,112px)_1fr_auto] items-center gap-2.5 text-xs">
          <span className="truncate text-ink-soft" title={r.label}>
            {r.label}
          </span>
          <span aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-line-faint">
            <span
              className="block h-full rounded-full bg-brand"
              style={{ width: `${r.value == null ? 0 : Math.max(2, Math.min(100, (r.value / max) * 100))}%` }}
            />
          </span>
          <span className="tabular w-12 text-right font-semibold">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** A compact table card body. */
export function MiniTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  if (!rows.length) return <Empty>Nothing to show for this period.</Empty>;
  return (
    <table className="w-full text-xs">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="text-left text-xs text-ink-muted">
          {head.map((h, i) => (
            <th key={h} scope="col" className={`pb-2 font-medium ${i ? 'text-right' : ''}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]} className="border-t border-line-faint">
            {r.map((c, i) => (
              <td key={i} className={`py-2 ${i ? 'tabular text-right font-semibold' : 'truncate text-ink-soft'}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export { Glyph };
