'use client';

import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import type { SortDir } from '@/components/ui/useTableView';

export { useTableView } from '@/components/ui/useTableView';

export interface ColumnHeader {
  label: ReactNode;
  align?: 'right';
  /** Sort key: with `onSort`, the header becomes a button. */
  sort?: string;
  width?: string | number;
  /** Heading for screen readers only (e.g. an actions column). */
  srOnly?: boolean;
}

const isColumn = (h: ReactNode | ColumnHeader): h is ColumnHeader =>
  !!h && typeof h === 'object' && !isValidElement(h) && 'label' in h;

/**
 * Compact data table: sticky header, optional sort, 44–52px rows. With `cards`, rows become stacked cards under
 * 768px; give each td a data-label there.
 * `cards="compact"` packs the card instead of listing label and value on each line: give each td a data-slot
 * (lead, title, status, main, fact, note, link, actions; see globals.css). Only "fact" cells show their data-label.
 */
export function DataTable({
  headers,
  children,
  label,
  sort,
  dir = 'asc',
  onSort,
  cards = false,
}: {
  headers: (ReactNode | ColumnHeader)[];
  children: ReactNode;
  label: string;
  sort?: string;
  dir?: SortDir;
  onSort?: (key: string) => void;
  cards?: boolean | 'compact';
}) {
  const box = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const [wide, setWide] = useState(false);
  const [boxed, setBoxed] = useState(false);

  // A scrolling wrapper would stop the header sticking to the page, so scroll only when the table does not fit.
  useEffect(() => {
    const b = box.current!;
    const t = table.current!;
    const measure = () => setWide(t.scrollWidth > b.clientWidth + 1);
    // Inside a clipping parent (not the page, a drawer or a dialog) a sticky offset would push the header over rows.
    for (let p = b.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p.tagName === 'MAIN' || p.getAttribute('role') === 'dialog') break;
      if (/(hidden|auto|scroll)/.test(getComputedStyle(p).overflow)) setBoxed(true);
    }
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(t);
    return () => ro.disconnect();
  }, []);

  // display:block (card layout) drops table semantics in browsers: state the roles.
  useEffect(() => {
    if (!cards) return;
    const t = table.current!;
    const roles = () => {
      t.querySelectorAll('tr').forEach((e) => e.setAttribute('role', 'row'));
      t.querySelectorAll('td').forEach((e) => e.setAttribute('role', 'cell'));
      t.querySelectorAll('tbody th').forEach((e) => e.setAttribute('role', 'rowheader'));
    };
    roles();
    const mo = new MutationObserver(roles);
    mo.observe(t, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [cards]);

  // relative: the screen-reader-only headings are absolute and would otherwise widen the whole page.
  // Below lg the box always scrolls, so the page never widens while the table is still being measured.
  return (
    <div ref={box} tabIndex={wide ? 0 : undefined} className={wide ? 'relative overflow-x-auto' : 'relative max-lg:overflow-x-auto'}>
      <table
        ref={table}
        className={`w-full border-collapse text-sm [&>tbody>tr:hover]:bg-subtle ${cards ? 'dt-cards' : ''} ${cards === 'compact' ? 'dt-compact' : ''}`}
        aria-label={label}
        role={cards ? 'table' : undefined}
      >
        <thead role={cards ? 'rowgroup' : undefined}>
          <tr>
            {headers.map((raw, i) => {
              const h: ColumnHeader = isColumn(raw) ? raw : { label: raw };
              const sortable = !!h.sort && !!onSort;
              const on = sortable && h.sort === sort;
              return (
                <th
                  key={i}
                  scope="col"
                  role={cards ? 'columnheader' : undefined}
                  aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  style={{ width: h.width }}
                  className={`h-9 whitespace-nowrap bg-subtle px-3 text-xs font-medium text-ink-muted shadow-[inset_0_-1px_0_theme(colors.line.DEFAULT)] ${h.align === 'right' ? 'text-right' : 'text-left'} ${wide || boxed ? '' : 'sticky top-[var(--sticky-top,0px)] z-[2] max-lg:static'}`}
                >
                  {sortable ? (
                    <button
                      type="button"
                      onClick={() => onSort!(h.sort!)}
                      className={`-mx-1 inline-flex min-h-[28px] items-center gap-1 rounded px-1 font-medium hover:text-ink touch:min-h-[44px] ${on ? 'text-ink' : ''} ${h.align === 'right' ? 'flex-row-reverse' : ''}`}
                    >
                      {h.label}
                      <Icon name={on && dir === 'desc' ? 'arrow-down' : 'arrow-up'} size={12} className={on ? '' : 'opacity-0'} />
                    </button>
                  ) : h.srOnly ? (
                    <span className="sr-only">{h.label}</span>
                  ) : (
                    h.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role={cards ? 'rowgroup' : undefined}>{children}</tbody>
      </table>
    </div>
  );
}

export const td = 'border-b border-line-faint px-3 py-2.5 align-middle';
/** Numbers, ids and dates never wrap. Add to `td`; `num` also right-aligns (pair with align: 'right'). */
export const nowrap = 'whitespace-nowrap';
export const num = 'whitespace-nowrap text-right tabular';
