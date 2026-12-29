import { useEffect, type ReactNode } from 'react';
import { SearchInput, Toolbar } from '@/components/ui/Toolbar';

/** Search and result count above one master-data table; `?q=` in the address prefills the search. */
export function MasterToolbar({
  noun,
  view,
  total,
  children,
  end,
  onClear,
  filtered = false,
}: {
  /** Plural, e.g. "carriers". */
  noun: string;
  view: { q: string; setQ: (q: string) => void; rows: unknown[] };
  total: number;
  children?: ReactNode;
  end?: ReactNode;
  /** Clears any other filter the tab has on. */
  onClear?: () => void;
  filtered?: boolean;
}) {
  const { setQ } = view;
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q');
    if (q) setQ(q);
  }, [setQ]);
  const n = view.rows.length;
  const one = noun.replace(/ies$/, 'y').replace(/(s)es$/, '$1').replace(/s$/, '');
  return (
    <Toolbar
      className="border-b border-line"
      count={n === total ? `${total} ${total === 1 ? one : noun}` : `${n} of ${total} ${noun}`}
      active={!!view.q || filtered}
      onClear={() => {
        setQ('');
        onClear?.();
      }}
      end={end}
    >
      <SearchInput label={`Search ${noun}`} value={view.q} onChange={setQ} placeholder={`Search ${noun}`} />
      {children}
    </Toolbar>
  );
}

/** The row shown when a search matches nothing. */
export function NoMatch({ noun, q }: { noun: string; q: string }) {
  return <p className="px-4 py-6 text-center text-sm text-ink-muted">No {noun} match “{q}”.</p>;
}
