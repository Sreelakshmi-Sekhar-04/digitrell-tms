'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { prettyDate } from '@/utils/format.utils';
import { TRUCK_STATUS_UI } from '@/constants/carrier.constants';
import type { Truck } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { DataTable, td } from '@/components/masters/Table';
import { TruckDrawer } from '@/components/carrier/TruckDrawer';

export function TrucksTab({ canManage, addSignal }: { canManage: boolean; addSignal: number }) {
  const { truckLabel } = useVehicleTypes();
  const [showInactive, setShowInactive] = useState(false);
  const list = useApi<{ trucks: Truck[]; counts: { total: number; ready: number } }>(
    `/carrier/trucks?includeInactive=${showInactive}`,
  );
  const [target, setTarget] = useState<Truck | 'new' | null>(null);

  useEffect(() => {
    if (addSignal > 0) setTarget('new');
  }, [addSignal]);


  if (list.loading && !list.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  if (list.error)
    return (
      <EmptyState
        title="Couldn't load trucks"
        action={
          <Button variant="secondary" onClick={list.reload}>
            Try again
          </Button>
        }
      >
        {list.error}
      </EmptyState>
    );
  const rows = list.data?.trucks ?? [];
  const blocked = rows.filter((t) => t.status === 'BLOCKED').length;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3">
        <p className="text-[13px] text-ink-muted" data-testid="truck-summary">
          {list.data?.counts.total ?? 0} trucks · {list.data?.counts.ready ?? 0} can take a shipment
          {blocked ? ` · ${blocked} blocked by documents` : ''}
        </p>
        <label className="flex min-h-[36px] items-center gap-2 text-[13px] text-ink-muted">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="h-4 w-4 accent-brand"
          />
          Show deactivated
        </label>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          title="No trucks yet"
          action={canManage ? <Button onClick={() => setTarget('new')}>Add a truck</Button> : undefined}
        >
          Add your own and attached trucks. Only trucks with valid documents can be assigned to a load.
        </EmptyState>
      ) : (
        <DataTable
          label="Trucks"
          headers={['Truck no.', 'Type', 'Capacity', 'Insurance', 'Fitness', 'Next expiry', 'Status', '']}
        >
          {rows.map((t) => {
            const doc = (k: string) => t.docs.find((x) => x.key === k)!;
            const docCell = (k: string) => {
              const x = doc(k);
              return (
                <span
                  className={x.state === 'EXPIRED' || x.state === 'EXPIRING' ? 'font-semibold text-tone-action' : ''}
                >
                  {x.state === 'MISSING'
                    ? 'Missing'
                    : `${x.state === 'EXPIRED' ? 'Expired' : 'Valid to'} ${prettyDate(x.expiry)}`}
                </span>
              );
            };
            const ui = TRUCK_STATUS_UI[t.status];
            return (
              <tr key={t.id} className={t.isActive ? '' : 'text-ink-muted'}>
                <td className={td}>
                  <div className="whitespace-nowrap font-semibold tabular">{t.number}</div>
                  <div className="text-xs text-ink-muted">{t.make || '—'}</div>
                </td>
                <td className={`${td} whitespace-nowrap`}>{truckLabel(t.truckType)}</td>
                <td className={`${td} whitespace-nowrap tabular`}>{t.capacityKg ? `${t.capacityKg / 1000} t` : '—'}</td>
                <td className={`${td} whitespace-nowrap`}>{docCell('insuranceExpiry')}</td>
                <td className={`${td} whitespace-nowrap`}>{docCell('fitnessExpiry')}</td>
                <td className={`${td} whitespace-nowrap`}>
                  {t.nextExpiry ? `${t.nextExpiry.label} · ${prettyDate(t.nextExpiry.date)}` : '—'}
                </td>
                <td className={td}>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                  <div className="mt-1 text-xs text-ink-muted" data-testid="truck-papers">
                    &#128206; {t.docs.filter((x) => x.file).length} of {t.docs.length} papers uploaded
                  </div>
                  {(t.status === 'BLOCKED' || t.status === 'EXPIRING' || t.status === 'ON_TRIP') && (
                    <div className="mt-1 text-xs text-ink-muted">{t.note}</div>
                  )}
                </td>
                <td className={`${td} text-right`}>
                  {canManage && (
                    <Button size="sm" variant="ghost" onClick={() => setTarget(t)} aria-label={`Edit ${t.number}`}>
                      Edit
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}

      <TruckDrawer target={target} canManage={canManage} onClose={() => setTarget(null)} onSaved={list.reload} />
    </>
  );
}
