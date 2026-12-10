'use client';

import type { ReactNode } from 'react';
import { rupees } from '@/utils/format.utils';
import type { Compare } from '@/types/intelligence.types';

/** Building blocks of the AI insights page: KPI tiles, panels, tables and two small chart forms. */

export type Fmt = 'count' | 'pct' | 'rupees' | 'hours';

export const fmt = (v: number | null | undefined, f: Fmt) => {
  if (v == null) return '—';
  if (f === 'pct') return `${v}%`;
  if (f === 'rupees') return rupees(v);
  if (f === 'hours') return v >= 48 ? `${Math.round((v / 24) * 10) / 10} d` : `${v} h`;
  return v.toLocaleString('en-IN');
};

/** "▲ 12% vs previous period" (or "pts" for percentages). Green when the move is the good way. */
export function Delta({
  cmp,
  f,
  better = 'up',
  vs = 'previous period',
  small = false,
}: {
  cmp: Compare;
  f: Fmt;
  better?: 'up' | 'down' | 'none';
  vs?: string;
  small?: boolean;
}) {
  const { current: c, previous: p } = cmp;
  const sz = small ? 'text-[11.5px]' : 'text-xs';
  if (c == null || p == null) return <span className={`${sz} text-ink-muted`}>No earlier figure to compare</span>;
  const diff = c - p;
  if (diff === 0) return <span className={`${sz} text-ink-muted`}>Same as {vs}</span>;
  const text =
    f === 'pct'
      ? `${Math.abs(diff)} pts`
      : p === 0
        ? f === 'rupees'
          ? rupees(Math.abs(diff))
          : String(Math.abs(Math.round(diff * 10) / 10))
        : `${Math.abs(Math.round((diff / p) * 100))}%`;
  const good = better === 'none' ? null : diff > 0 === (better === 'up');
  const tone = good == null ? 'text-ink-muted' : good ? 'text-tone-success' : 'text-tone-danger';
  return (
    <span className={`inline-flex items-center gap-1 ${sz} font-semibold ${tone}`}>
      <span aria-hidden="true">{diff > 0 ? '▲' : '▼'}</span>
      <span className="sr-only">{diff > 0 ? 'Up' : 'Down'}</span>
      {text} <span className="font-normal text-ink-muted">vs {vs}</span>
    </span>
  );
}

/**
 * Tiny axis-less trend line for a KPI card. Green when the series moved the good way (see `better`), red when it
 * moved the bad way, teal when direction has no good or bad. Gaps (null) break the line. Values are also read out.
 */
export function Sparkline({
  data,
  labels,
  better = 'up',
  f = 'count',
}: {
  data: (number | null)[];
  labels?: string[];
  better?: 'up' | 'down' | 'none';
  f?: Fmt;
}) {
  const pts = data.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  if (pts.length < 2) return null;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  const span = hi - lo || 1;
  const x = (i: number) => 2 + (i / Math.max(1, data.length - 1)) * 96;
  const y = (v: number) => (hi === lo ? 15 : 27 - ((v - lo) / span) * 24);
  let d = '';
  data.forEach((v, i) => {
    if (v == null) return;
    d += `${i > 0 && data[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
  });
  const first = pts[0].v;
  const last = pts[pts.length - 1];
  const diff = last.v - first;
  const tone =
    better === 'none' || diff === 0 ? 'text-brand' : diff > 0 === (better === 'up') ? 'text-tone-success' : 'text-tone-danger';
  const word = diff === 0 ? 'flat' : diff > 0 ? 'rising' : 'falling';
  return (
    <>
      <div className={`relative h-[22px] w-full ${tone}`} aria-hidden="true">
        <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-full w-full overflow-visible">
          <path
            d={d}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {/* HTML dot, so it stays round while the line stretches to the card width. */}
        <span
          className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current"
          style={{ left: `${x(last.i)}%`, top: `${(y(last.v) / 30) * 100}%` }}
        />
      </div>
      <span className="sr-only">
        Trend {word}:{' '}
        {data.map((v, i) => `${labels?.[i] ?? `period ${i + 1}`} ${fmt(v, f)}`).join(', ')}.
      </span>
    </>
  );
}

/** Compact KPI tile: label, big value, change line, and an optional sparkline along the bottom. */
export function Kpi({
  label,
  value,
  cmp,
  f = 'count',
  better = 'up',
  note,
  hint,
  sparkline,
  sparkLabels,
}: {
  label: string;
  value?: number | null;
  cmp?: Compare;
  f?: Fmt;
  better?: 'up' | 'down' | 'none';
  note?: ReactNode;
  /** How the figure is calculated; shown on hover or focus of the (i). */
  hint?: string;
  /** One value per period, oldest first. Null = no figure for that period. */
  sparkline?: (number | null)[];
  sparkLabels?: string[];
}) {
  const v = cmp ? cmp.current : value;
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-card border border-line bg-white px-3.5 py-2.5">
      <span className="flex items-center gap-1 text-[12px] font-medium text-ink-muted">
        <span className="truncate">{label}</span>
        {hint && (
          <span
            tabIndex={0}
            className="group relative inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full border border-line-strong text-[10px] font-bold text-ink-muted outline-none focus-visible:border-brand"
          >
            <span aria-hidden="true">i</span>
            <span className="sr-only">How this is calculated: {hint}</span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-full z-20 mt-1.5 hidden w-60 -translate-x-1/2 rounded-md bg-ink px-2.5 py-2 text-[11.5px] font-normal leading-snug text-white shadow-float group-hover:block group-focus:block"
            >
              {hint}
            </span>
          </span>
        )}
      </span>
      <span className="tabular font-display text-[21px] font-bold leading-tight">{fmt(v, f)}</span>
      {cmp ? (
        <Delta cmp={cmp} f={f} better={better} small />
      ) : (
        note && <span className="text-[11.5px] leading-snug text-ink-muted">{note}</span>
      )}
      {sparkline && v != null && (
        <div className="mt-auto pt-1.5">
          <Sparkline data={sparkline} labels={sparkLabels} better={better} f={f} />
        </div>
      )}
    </div>
  );
}

/** White card with a heading row. */
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`flex min-w-0 flex-col rounded-card border border-line bg-white ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-2 px-3.5 pb-1 pt-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[12px] text-ink-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="flex flex-1 flex-col px-3.5 pb-3 pt-2">{children}</div>
    </section>
  );
}

/** One label / value line inside a panel. */
export function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line-faint py-2 last:border-0">
      <span className="text-[13px] text-ink-muted">{label}</span>
      <div className="tabular text-right text-sm font-semibold">{children}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-3 text-[13px] text-ink-muted">{children}</p>;
}

/** Plain, scrollable table. `right` marks numeric columns. */
export function DataTable({
  caption,
  head,
  rows,
  right = [],
}: {
  caption: string;
  head: string[];
  rows: ReactNode[][];
  right?: number[];
}) {
  return (
    <div className="-mx-3.5 overflow-x-auto">
      <table className="w-full min-w-[420px] text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-left text-[12px] text-ink-muted">
            {head.map((h, i) => (
              <th key={h} scope="col" className={`px-3.5 pb-1.5 font-medium ${right.includes(i) ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={n} className="border-t border-line-faint">
              {r.map((c, i) => (
                <td
                  key={i}
                  className={`px-3.5 py-1.5 ${right.includes(i) ? 'tabular text-right' : ''} ${i === 0 ? 'font-medium' : ''}`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Hidden table so screen readers get every chart value. */
function ChartTable({
  caption,
  data,
  f,
}: {
  caption: string;
  data: { label: string; value: number | null }[];
  f: Fmt;
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <tbody>
        {data.map((d) => (
          <tr key={d.label}>
            <th scope="row">{d.label}</th>
            <td>{fmt(d.value, f)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Tip = ({ label, value }: { label: string; value: string }) => (
  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[11.5px] font-semibold text-white shadow-float group-hover:block group-focus:block">
    {label}: {value}
  </span>
);

/** Single-series column chart: one teal bar per period, value on hover or focus. */
export function Bars({
  caption,
  data,
  f,
}: {
  caption: string;
  data: { label: string; value: number | null }[];
  f: Fmt;
}) {
  const max = Math.max(1, ...data.map((d) => d.value ?? 0));
  if (data.every((d) => !d.value)) return <Empty>No figures in these periods yet.</Empty>;
  return (
    <figure className="m-0">
      <div aria-hidden="true" className="flex h-28 items-end gap-1.5 border-b border-line">
        {data.map((d) => (
          <div
            key={d.label}
            tabIndex={0}
            className="group relative flex h-full flex-1 items-end justify-center outline-none focus-visible:bg-brand-soft"
          >
            <Tip label={d.label} value={fmt(d.value, f)} />
            <div
              className="w-full max-w-[28px] rounded-t-[4px] bg-brand transition group-hover:bg-brand-dark"
              style={{ height: `${d.value ? Math.max(3, (d.value / max) * 100) : 0}%` }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex gap-1.5">
        {data.map((d) => (
          <span key={d.label} className="flex-1 truncate text-center text-[10.5px] text-ink-muted">
            {d.label}
          </span>
        ))}
      </div>
      <ChartTable caption={caption} data={data} f={f} />
    </figure>
  );
}

/**
 * Single-series line for percentages (0–100): gaps where a period has no figure. Soft area under the line,
 * gridlines labelled at 25/50/75%, and the latest point labelled.
 */
export function Line({ caption, data }: { caption: string; data: { label: string; value: number | null }[] }) {
  if (data.every((d) => d.value == null)) return <Empty>No figures in these periods yet.</Empty>;
  const n = data.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => 100 - v;
  // Path segments break at missing periods instead of drawing through them.
  let path = '';
  let area = '';
  let run: number[] = [];
  const closeRun = () => {
    if (run.length > 1) {
      area += `M${x(run[0])},100 ${run.map((i) => `L${x(i)},${y(data[i].value!)}`).join(' ')} L${x(run[run.length - 1])},100 Z `;
    }
    run = [];
  };
  data.forEach((d, i) => {
    if (d.value == null) {
      closeRun();
      return;
    }
    const prev = data[i - 1];
    path += `${prev && prev.value != null ? 'L' : 'M'}${x(i)},${y(d.value)} `;
    run.push(i);
  });
  closeRun();
  const lastIdx = data.map((d) => d.value).reduce<number>((a, v, i) => (v != null ? i : a), -1);
  return (
    <figure className="m-0">
      <div aria-hidden="true" className="relative ml-7 h-32 border-b border-line">
        {[25, 50, 75].map((g) => (
          <div
            key={g}
            className="absolute inset-x-0 border-t border-dashed border-line-faint"
            style={{ top: `${100 - g}%` }}
          >
            <span className="absolute -left-7 -top-2 w-6 text-right text-[10px] text-ink-muted">{g}%</span>
          </div>
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
        >
          <path d={area} fill="#0E6B7A" fillOpacity="0.1" />
          <path
            d={path}
            fill="none"
            stroke="#0E6B7A"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        </svg>
        {data.map((d, i) =>
          d.value == null ? null : (
            <div
              key={d.label}
              tabIndex={0}
              className="group absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 outline-none"
              style={{ left: `${x(i)}%`, top: `${y(d.value)}%` }}
            >
              <Tip label={d.label} value={`${d.value}%`} />
              <span className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand group-hover:scale-125 group-focus-visible:scale-125" />
              {i === lastIdx && (
                <span className="absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 text-[11px] font-bold text-brand-dark group-hover:hidden group-focus:hidden">
                  {d.value}%
                </span>
              )}
            </div>
          ),
        )}
        <span className="absolute -left-7 -top-2 w-6 text-right text-[10px] text-ink-muted">100%</span>
      </div>
      <div aria-hidden="true" className="ml-7 mt-1.5 flex">
        {data.map((d) => (
          <span key={d.label} className="flex-1 truncate text-center text-[10.5px] text-ink-muted">
            {d.label}
          </span>
        ))}
      </div>
      <ChartTable caption={caption} data={data} f="pct" />
    </figure>
  );
}

export interface HBarRow {
  label: string;
  /** Amount drawn as the bar. */
  value: number | null;
  /** Reference (budget or target). Bar turns red, and the row says "over", when value exceeds it. */
  limit?: number | null;
  /** Right-hand text, for example "₹6,12,000 / ₹5,60,000". */
  right: string;
  /** Small second line under the label. */
  note?: string;
}

/** Horizontal progress bars, one per row. Over-limit rows are red and also say so in words. */
export function HBars({
  caption,
  rows,
  limitWord = 'budget',
  max,
}: {
  caption: string;
  rows: HBarRow[];
  limitWord?: string;
  /** Fixed full-bar value (100 for percentages). Default: the largest value or limit. */
  max?: number;
}) {
  if (!rows.length) return <Empty>Nothing to show in this period.</Empty>;
  const scale = max ?? Math.max(1, ...rows.map((r) => Math.max(r.value ?? 0, r.limit ?? 0)));
  return (
    <figure className="m-0">
      <figcaption className="sr-only">{caption}</figcaption>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => {
          const over = r.limit != null && r.value != null && r.value > r.limit;
          const pct = ((r.value ?? 0) / scale) * 100;
          return (
            <li key={r.label} className="min-w-0">
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate font-medium">{r.label}</span>
                <span className={`tabular shrink-0 text-[12.5px] ${over ? 'font-semibold text-tone-danger' : 'text-ink-soft'}`}>
                  {r.right}
                  {over && <span className="sr-only"> (over {limitWord})</span>}
                </span>
              </div>
              <div className="relative mt-1 h-2 rounded-full bg-line-faint" aria-hidden="true">
                <div
                  className={`h-full rounded-full ${over ? 'bg-tone-danger' : 'bg-brand'}`}
                  style={{ width: `${Math.max(r.value ? 2 : 0, pct)}%` }}
                />
                {r.limit != null && (
                  <span
                    className="absolute -top-0.5 h-3 w-0.5 bg-ink-soft"
                    style={{ left: `${Math.min(100, (r.limit / scale) * 100)}%` }}
                  />
                )}
              </div>
              {(r.note || over) && (
                <p className="mt-0.5 text-[11.5px] text-ink-muted">
                  {over ? `Over ${limitWord}` : ''}
                  {over && r.note ? ' · ' : ''}
                  {r.note}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

/** Small grid of label / value tiles for the few figures that are not a chart. */
export function MiniStats({
  items,
}: {
  items: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'danger' | 'action' }[];
}) {
  return (
    <dl className="grid grid-cols-2 gap-2">
      {items.map((s) => (
        <div key={s.label} className="min-w-0 rounded-lg bg-canvas px-2.5 py-2">
          <dt className="truncate text-[11.5px] text-ink-muted" title={s.label}>
            {s.label}
          </dt>
          <dd
            className={`tabular m-0 text-[17px] font-bold leading-tight ${
              s.tone === 'danger' ? 'text-tone-danger' : s.tone === 'action' ? 'text-tone-action' : ''
            }`}
          >
            {s.value}
          </dd>
          {s.sub && <dd className="m-0 text-[11.5px] leading-snug text-ink-muted">{s.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** Two-part share bar (for example contract vs spot) with a legend under it. */
export function Split({ parts }: { parts: { label: string; value: number; note: string; cls: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <Empty>Nothing awarded in this period.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {parts.map((p) =>
          p.value ? (
            <div key={p.label} className={`${p.cls} h-full`} style={{ width: `${(p.value / total) * 100}%` }} />
          ) : null,
        )}
      </div>
      <ul className="flex flex-col gap-1.5">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2 text-[13px]">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${p.cls}`} aria-hidden="true" />
            <span className="flex-1">{p.label}</span>
            <span className="tabular font-semibold">{rupees(p.value)}</span>
            <span className="tabular w-10 text-right text-ink-muted">{Math.round((p.value / total) * 100)}%</span>
            <span className="hidden text-ink-muted sm:inline">· {p.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Segmented control (period, week/month). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex overflow-hidden rounded-btn border border-line-strong bg-white"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-[44px] border-r border-line-strong px-3 text-[13px] font-semibold last:border-r-0 ${
            value === o.id ? 'bg-brand text-white' : 'text-ink-soft hover:bg-brand-soft'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
