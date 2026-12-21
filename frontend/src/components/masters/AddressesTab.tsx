'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { locationMissing } from '@/utils/master.utils';
import { ADDRESS_KIND_LABELS } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { DataTable, td } from '@/components/masters/Table';
import { LocationDrawer } from '@/components/masters/LocationDrawer';
import type { Address } from '@/types/master.types';

/** Master data > Locations: pickup and delivery points with the consignor or consignee company at each. */
export function AddressesTab({ addSignal }: { addSignal: number }) {
  const [showInactive, setShowInactive] = useState(false);
  const list = useApi<{ addresses: Address[] }>(`/addresses?includeInactive=${showInactive}`);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);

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
      <div className="flex justify-end px-4 pt-3">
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
        <EmptyState title="No saved locations" action={<Button onClick={() => setEditing('new')}>Add a location</Button>}>
          Save your pickup and delivery points once, with the company at each; bookings then pick them from a list.
        </EmptyState>
      ) : (
        <DataTable
          label="Locations"
          headers={['Location', 'Company / consignee', 'Place', 'Type', 'Contact', 'Status', '']}
        >
          {rows.map((a) => {
            const missing = locationMissing(a);
            return (
              <tr key={a.id} className={a.isActive ? '' : 'text-ink-muted'}>
                <td className={td}>
                  <div className="font-semibold">{a.name}</div>
                  <div className="text-xs text-ink-muted">{a.line1}</div>
                </td>
                <td className={td}>
                  {a.consigneeName ?? '—'}
                  {a.gstin && <div className="tabular text-xs text-ink-muted">GSTIN {a.gstin}</div>}
                </td>
                <td className={td}>
                  {a.city}
                  {(a.state || a.pincode) && (
                    <div className="text-xs text-ink-muted">{[a.state, a.pincode].filter(Boolean).join(' ')}</div>
                  )}
                </td>
                <td className={td}>{ADDRESS_KIND_LABELS[a.kind] ?? a.kind}</td>
                <td className={td}>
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
                <td className={td}>
                  <div className="flex flex-wrap gap-1">
                    {a.isActive ? <Chip tone="success">Active</Chip> : <Chip tone="neutral">Deactivated</Chip>}
                    {missing.length > 0 && (
                      <Chip tone="action">Missing {missing.join(', ')}</Chip>
                    )}
                  </div>
                </td>
                <td className={`${td} text-right`}>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(a)} aria-label={`Edit ${a.name}`}>
                    Edit
                  </Button>
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}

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
