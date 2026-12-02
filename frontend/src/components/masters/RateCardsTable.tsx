import { Button } from '@/components/ui/Button';
import { rupees } from '@/utils/format.utils';
import { DataTable, td } from '@/components/masters/Table';
import { RateCardValidity } from '@/components/masters/RateCardValidity';
import type { RateCard } from '@/types/master.types';

/** One row per carrier: how many rates, the lowest and highest, and whether the card is current. */
export function RateCardsTable({
  cards,
  canManage,
  onOpen,
}: {
  cards: RateCard[];
  canManage: boolean;
  onOpen: (c: RateCard) => void;
}) {
  return (
    <DataTable label="Rate cards" headers={['Carrier', 'Rates', 'Lowest – highest', 'Validity', '']}>
      {cards.map((c) => {
        const rates = c.lines.map((l) => l.rate ?? 0);
        return (
          <tr key={c.id} className={c.validity === 'CURRENT' ? '' : 'text-ink-muted'}>
            <td className={`${td} font-semibold`}>{c.carrier.name}</td>
            <td className={td}>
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
            <td className={`${td} tabular whitespace-nowrap`}>
              {rates.length
                ? Math.min(...rates) === Math.max(...rates)
                  ? rupees(rates[0])
                  : `${rupees(Math.min(...rates))} – ${rupees(Math.max(...rates))}`
                : '—'}
            </td>
            <td className={td}>
              <RateCardValidity c={c} />
            </td>
            <td className={`${td} text-right`}>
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
