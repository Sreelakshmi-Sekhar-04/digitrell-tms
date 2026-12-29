import type { ReactNode } from 'react';
import { SearchInput, Toolbar } from '@/components/ui/Toolbar';

/** The row above a Carrier management table: search, how many, and the deactivated switch. */
export function ListTools({
  label,
  placeholder,
  q,
  onSearch,
  count,
  showInactive,
  onShowInactive,
  note,
}: {
  label: string;
  placeholder: string;
  q: string;
  onSearch: (v: string) => void;
  count: ReactNode;
  showInactive?: boolean;
  onShowInactive?: (v: boolean) => void;
  /** A line about what this list is, under the tools. */
  note?: ReactNode;
}) {
  return (
    <div className="border-b border-line">
      <Toolbar
        active={!!q}
        onClear={() => onSearch('')}
        count={count}
        end={
          onShowInactive && (
            <label className="flex min-h-[30px] cursor-pointer items-center gap-2 text-sm text-ink-muted touch:min-h-[44px]">
              <input type="checkbox" checked={showInactive} onChange={(e) => onShowInactive(e.target.checked)} className="h-4 w-4 accent-brand" />
              Show deactivated
            </label>
          )
        }
      >
        <SearchInput label={label} value={q} onChange={onSearch} placeholder={placeholder} />
      </Toolbar>
      {note && <p className="px-3 pb-2.5 text-xs text-ink-muted">{note}</p>}
    </div>
  );
}

export const NoMatch = ({ q }: { q: string }) => <p className="px-4 py-3 text-sm text-ink-muted">Nothing matches “{q}”.</p>;
