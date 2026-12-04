import Link from 'next/link';
import { Card, EmptyState } from '@/components/ui/Card';
import { TripStatusChip } from '@/components/ui/Chip';
import { DataTable, td } from '@/components/masters/Table';
import { tonnes } from '@/utils/format.utils';
import type { TripSummary } from '@/types/trip.types';

export function ActiveTripsCard({ trips }: { trips: TripSummary[] }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4">
        <h2 className="text-[17px] font-semibold">Active shipments</h2>
        <Link href="/shipments" className="text-[13px] font-semibold text-brand-dark hover:underline">
          All shipments
        </Link>
      </div>
      {trips.length === 0 ? (
        <EmptyState title="No active shipments">Everything is delivered and paid.</EmptyState>
      ) : (
        <DataTable label="Active shipments" headers={['Shipment', 'Lane', 'Carrier', 'Status', 'Next step']}>
          {trips.map((t) => (
            <tr key={t.id}>
              <td className={`${td} font-semibold`}>
                <Link href={`/shipments/${t.id}`} className="hover:underline">
                  {t.number}
                </Link>
              </td>
              <td className={td}>
                {t.origin} → {t.destination}
                <div className="text-xs text-ink-muted">
                  {t.truckType} · {tonnes(t.weightTonnes)}
                </div>
              </td>
              <td className={td}>{t.carrier ?? <span className="text-ink-muted">Not yet</span>}</td>
              <td className={td}>
                <TripStatusChip status={t.status} />
              </td>
              <td className={`${td} text-ink-muted`}>{t.nextStep}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </Card>
  );
}
