import { Button } from '@/components/ui/Button';
import { rupees } from '@/utils/format.utils';
import type { SortDir } from '@/components/ui/useTableView';
import { DataTable, td } from '@/components/masters/Table';
import { RateCardValidity } from '@/components/masters/RateCardValidity';
import type { RateCard } from '@/types/master.types';

/** One row per carrier: how many rates, the lowest and highest, and whether the card is current. */
export function RateCardsTable({
  view,
  canManage,
  onOpen,
}: {
  view: { rows: RateCard[]; sort?: string; dir: SortDir; onSort: (key: string) => void };
  canManage: boolean;
  onOpen: (c: RateCard) => void;
}) {
  return (
    <DataTable
      label="Rate cards"
      cards="compact"
      sort={view.sort}
      dir={view.dir}
      onSort={view.onSort}
      headers={[
        { label: 'Carrier', sort: 'carrier' },
        { label: 'Rates', sort: 'rates' },
        { label: 'Lowest – highest', sort: 'low' },
        'Validity',
        { label: 'Actions', srOnly: true },
      ]}
    >
      {view.rows.map((c) => {
        const rates = c.lines.map((l) => l.rate ?? 0);
        return (
          <tr key={c.id} className={c.validity === 'CURRENT' ? '' : 'text-ink-muted'}>
            <td data-slot="title" className={`${td} font-semibold`}>{c.carrier.name}</td>
            <td data-slot="main" data-label="Rates" className={td}>
              <span className="block">
                {c.lines.length} rate{c.lines.length === 1 ? '' : 's'}
              </span>
              <span className="block text-xs text-ink-muted">
                {c.lines
                  .slice(0, 2)
                  .map((l) => `${l.origin} → ${l.destination}, ${l.truckType}`)
                  .join(' · ')}
                {c.lines.length > 2 ? ` · +${c.lines.length - 2} more` : ''}
              </span>
            </td>
            <td data-slot="fact" data-label="Lowest – highest" className={`${td} tabular whitespace-nowrap`}>
              {rates.length
                ? Math.min(...rates) === Math.max(...rates)
                  ? rupees(rates[0])
                  : `${rupees(Math.min(...rates))} – ${rupees(Math.max(...rates))}`
                : '—'}
            </td>
            <td data-slot="status" data-label="Validity" className={td}>
              <RateCardValidity c={c} />
            </td>
            <td data-slot="actions" className={`${td} text-right`}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onOpen(c)}
                aria-label={`${canManage ? 'Edit' : 'View'} rate card for ${c.carrier.name}`}
              >
                {canManage ? 'Edit' : 'View'}
              </Button>
            </td>
          </tr>
        );
      })}
    </DataTable>
  );
}
