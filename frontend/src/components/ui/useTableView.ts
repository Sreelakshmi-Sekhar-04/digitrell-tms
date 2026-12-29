'use client';

import { useState } from 'react';

export type SortDir = 'asc' | 'desc';
type SortValue = string | number | null | undefined;

/** Search and sort for a list already on the client. Feed rows to DataTable, q to SearchInput, the rest to DataTable. */
export function useTableView<T>(
  rows: T[],
  { search, sorts = {} }: { search?: (row: T) => string; sorts?: Record<string, (row: T) => SortValue> },
) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<string>();
  const [dir, setDir] = useState<SortDir>('asc');
  const needle = q.trim().toLowerCase();
  let out = needle && search ? rows.filter((r) => search(r).toLowerCase().includes(needle)) : rows;
  const by = sort ? sorts[sort] : undefined;
  if (by) {
    const sign = dir === 'asc' ? 1 : -1;
    out = [...out].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      // Empty values stay last either way.
      if (x == null || x === '') return y == null || y === '' ? 0 : 1;
      if (y == null || y === '') return -1;
      return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true }));
    });
  }
  const onSort = (key: string) => {
    if (key === sort) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(key);
      setDir('asc');
    }
  };
  return { rows: out, q, setQ, sort, dir, onSort };
}
