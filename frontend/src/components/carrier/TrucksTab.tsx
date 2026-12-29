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
import { DataTable, nowrap, num, td, useTableView } from '@/components/masters/Table';
import { ListTools, NoMatch } from '@/components/carrier/ListTools';
import { useOpenFromLink } from '@/hooks/useOpenFromLink';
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

  const table = useTableView(list.data?.trucks ?? [], {
    search: (t) => `${t.number} ${t.number.replace(/\s/g, '')} ${t.make ?? ''} ${truckLabel(t.truckType)} ${TRUCK_STATUS_UI[t.status].label}`,
    sorts: {
      number: (t) => t.number,
      type: (t) => truckLabel(t.truckType),
      capacity: (t) => t.capacityKg,
      expiry: (t) => t.nextExpiry?.date,
      status: (t) => TRUCK_STATUS_UI[t.status].label,
    },
  });


  // Opened from the header search: the edit drawer, or for a role that cannot edit, the list narrowed to it.
  useOpenFromLink(list.data?.trucks, (t) => (canManage ? setTarget(t) : table.setQ(t.number)));

  if (list.loading && !list.data)
    return (
      <div className="p-4">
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
  const all = list.data?.trucks ?? [];
  const rows = table.rows;
  const blocked = all.filter((t) => t.status === 'BLOCKED').length;

  return (
    <>
      <ListTools
        label="Search trucks"
        placeholder="Search number or type"
        q={table.q}
        onSearch={table.setQ}
        showInactive={showInactive}
        onShowInactive={setShowInactive}
        count={
          <>
            <span data-testid="truck-summary">
              {list.data?.counts.total ?? 0} trucks · {list.data?.counts.ready ?? 0} can take a shipment
              {blocked ? ` · ${blocked} blocked by documents` : ''}
            </span>
            {table.q && ` · ${rows.length} shown`}
          </>
        }
      />
      {all.length > 0 && rows.length === 0 ? (
        <NoMatch q={table.q} />
      ) : all.length === 0 ? (
        <EmptyState
          title="No trucks yet"
          action={canManage ? <Button onClick={() => setTarget('new')}>Add a truck</Button> : undefined}
        >
          Add your own and attached trucks. Only trucks with valid documents can be assigned to a load.
        </EmptyState>
      ) : (
        <DataTable
          label="Trucks"
          cards="compact"
          sort={table.sort}
          dir={table.dir}
          onSort={table.onSort}
          headers={[
            { label: 'Truck no.', sort: 'number' },
            { label: 'Type', sort: 'type' },
            { label: 'Capacity', sort: 'capacity', align: 'right' },
            'Insurance',
            'Fitness',
            { label: 'Next expiry', sort: 'expiry' },
            { label: 'Status', sort: 'status' },
            { label: 'Edit', srOnly: true },
          ]}
        >
          {rows.map((t) => {
            const doc = (k: string) => t.docs.find((x) => x.key === k)!;
            const docCell = (k: string) => {
              const x = doc(k);
              const tone = x.state === 'EXPIRED' || x.state === 'MISSING' ? 'font-semibold text-tone-danger' : x.state === 'EXPIRING' ? 'font-semibold text-tone-action' : '';
              const word = x.state === 'EXPIRED' ? 'Expired' : x.state === 'EXPIRING' ? 'Expiring' : 'Valid to';
              return <span className={tone}>{x.state === 'MISSING' ? 'Missing' : `${word} ${prettyDate(x.expiry)}`}</span>;
            };
            const ui = TRUCK_STATUS_UI[t.status];
            return (
              <tr key={t.id} className={t.isActive ? '' : 'text-ink-muted'}>
                <td data-slot="title" className={td}>
                  <div className={`${nowrap} font-semibold tabular`}>{t.number}</div>
                  <div className="text-xs text-ink-muted">{t.make || '—'}</div>
                </td>
                <td data-slot="fact" className={`${td} ${nowrap}`} data-label="Type">{truckLabel(t.truckType)}</td>
                <td data-slot="fact" className={`${td} ${num}`} data-label="Capacity">{t.capacityKg ? `${t.capacityKg / 1000} t` : '—'}</td>
                <td data-slot="fact" className={`${td} ${nowrap}`} data-label="Insurance">{docCell('insuranceExpiry')}</td>
                <td data-slot="fact" className={`${td} ${nowrap}`} data-label="Fitness">{docCell('fitnessExpiry')}</td>
                <td data-slot="fact" className={td} data-label="Next expiry">
                  {t.nextExpiry ? `${t.nextExpiry.label} · ${prettyDate(t.nextExpiry.date)}` : '—'}
                </td>
                <td data-slot="main" className={td}>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                  <div className="mt-1 whitespace-nowrap text-xs text-ink-muted" data-testid="truck-papers">
                    {t.docs.filter((x) => x.file).length} of {t.docs.length} papers uploaded
                  </div>
                  {(t.status === 'BLOCKED' || t.status === 'EXPIRING' || t.status === 'ON_TRIP') && (
                    <div className="mt-1 text-xs text-ink-muted">{t.note}</div>
                  )}
                </td>
                <td data-slot="actions" className={`${td} text-right`}>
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
