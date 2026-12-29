'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { locationMissing } from '@/utils/master.utils';
import { ADDRESS_KIND_LABELS } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { DataTable, nowrap, td, useTableView } from '@/components/masters/Table';
import { MasterToolbar, NoMatch } from '@/components/masters/MasterToolbar';
import { LocationDrawer } from '@/components/masters/LocationDrawer';
import type { Address } from '@/types/master.types';

/** Master data > Locations: pickup and delivery points with the consignor or consignee company at each. */
export function AddressesTab({ addSignal }: { addSignal: number }) {
  const [showInactive, setShowInactive] = useState(false);
  const list = useApi<{ addresses: Address[] }>(`/addresses?includeInactive=${showInactive}`);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);

  const view = useTableView(list.data?.addresses ?? [], {
    search: (a) => [a.name, a.line1, a.city, a.state, a.pincode, a.consigneeName, a.gstin, a.contactName].filter(Boolean).join(' '),
    sorts: { name: (a) => a.name, company: (a) => a.consigneeName, city: (a) => a.city },
  });

  useEffect(() => {
    if (addSignal > 0) setEditing('new');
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
        title="Couldn't load locations"
        action={
          <Button variant="secondary" onClick={list.reload}>
            Try again
          </Button>
        }
      >
        {list.error}
      </EmptyState>
    );
  const rows = list.data?.addresses ?? [];

  return (
    <>
      <MasterToolbar
        noun="locations"
        view={view}
        total={rows.length}
        end={
          <label className="flex min-h-[30px] items-center gap-2 text-sm text-ink-muted touch:min-h-[44px]">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            Show deactivated
          </label>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="No saved locations" action={<Button onClick={() => setEditing('new')}>Add a location</Button>}>
          Save your pickup and delivery points once, with the company at each; bookings then pick them from a list.
        </EmptyState>
      ) : (
        <DataTable
          label="Locations"
          cards="compact"
          sort={view.sort}
          dir={view.dir}
          onSort={view.onSort}
          headers={[
            { label: 'Location', sort: 'name' },
            { label: 'Company / consignee', sort: 'company' },
            { label: 'Place', sort: 'city' },
            'Type',
            'Contact',
            'Status',
            { label: 'Actions', srOnly: true },
          ]}
        >
          {view.rows.map((a) => {
            const missing = locationMissing(a);
            return (
              <tr key={a.id} className={a.isActive ? '' : 'text-ink-muted'}>
                <td data-slot="title" className={td}>
                  <div className="font-semibold">{a.name}</div>
                  <div className="text-xs text-ink-muted">{a.line1}</div>
                </td>
                <td data-slot="fact" data-label="Company" className={td}>
                  {a.consigneeName ?? '—'}
                  {a.gstin && <div className="tabular text-xs text-ink-muted">GSTIN {a.gstin}</div>}
                </td>
                <td data-slot="fact" data-label="Place" className={td}>
                  {a.city}
                  {(a.state || a.pincode) && (
                    <div className="text-xs text-ink-muted">{[a.state, a.pincode].filter(Boolean).join(' ')}</div>
                  )}
                </td>
                <td data-slot="fact" data-label="Type" className={td}>{ADDRESS_KIND_LABELS[a.kind] ?? a.kind}</td>
                <td data-slot="fact" data-label="Contact" className={td}>
                  {a.contactName || a.contactPhone ? (
                    <>
                      {a.contactName ?? ''}
                      {a.contactName && a.contactPhone ? ' · ' : ''}
                      {a.contactPhone ? prettyPhone(a.contactPhone) : ''}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td data-slot="status" data-label="Status" className={td}>
                  <div className="flex flex-wrap gap-1">
                    {a.isActive ? <Chip tone="success">Active</Chip> : <Chip tone="neutral">Deactivated</Chip>}
                    {missing.length > 0 && (
                      <Chip tone="action">Missing {missing.join(', ')}</Chip>
                    )}
                  </div>
                </td>
                <td data-slot="actions" className={`${td} text-right`}>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(a)} aria-label={`Edit ${a.name}`}>
                    Edit
                  </Button>
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}
      {rows.length > 0 && view.rows.length === 0 && <NoMatch noun="locations" q={view.q} />}

      <LocationDrawer
        editing={editing}
        allowDeactivate
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          list.reload();
        }}
      />
    </>
  );
}
