'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { prettyDate } from '@/utils/format.utils';
import { LANGUAGE_LABELS } from '@/constants/master.constants';
import { DRIVER_LOGIN_UI, DRIVER_STATUS_UI } from '@/constants/carrier.constants';
import type { Driver } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { DataTable, nowrap, num, td, useTableView } from '@/components/masters/Table';
import { ListTools, NoMatch } from '@/components/carrier/ListTools';
import { PhoneLink } from '@/components/carrier/PhoneLink';
import { useOpenFromLink } from '@/hooks/useOpenFromLink';
import { DriverDrawer } from '@/components/carrier/DriverDrawer';
function UpiCell({ x }: { x: Driver }) {
  if (!x.upi.id) return <span className="text-ink-muted">Not added</span>;
  return (
    <div>
      <div className="whitespace-nowrap">{x.upi.id}</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {x.upi.verified ? <Chip tone="success">Verified</Chip> : <Chip tone="action">Not verified</Chip>}
        {x.upi.pending && <Chip tone="action">Change waiting</Chip>}
      </div>
    </div>
  );
}

export function DriversTab({
  canManage,
  canInviteApp,
  canApproveUpi,
  canVerifyUpi,
  addSignal,
}: {
  canManage: boolean;
  canInviteApp: boolean;
  canApproveUpi: boolean;
  canVerifyUpi: boolean;
  addSignal: number;
}) {
  const [showInactive, setShowInactive] = useState(false);
  const list = useApi<{ drivers: Driver[] }>(`/carrier/drivers?includeInactive=${showInactive}`);
  const [target, setTarget] = useState<Driver | 'new' | null>(null);

  useEffect(() => {
    if (addSignal > 0) setTarget('new');
  }, [addSignal]);
  const table = useTableView(list.data?.drivers ?? [], {
    search: (x) => `${x.name} ${x.phone} ${x.licenceNumber ?? ''} ${x.licenceClass ?? ''} ${x.currentTrip ?? ''} ${DRIVER_STATUS_UI[x.status].label}`,
    sorts: { name: (x) => x.name, licence: (x) => x.licenceExpiry, status: (x) => DRIVER_STATUS_UI[x.status].label },
  });

  // Opened from the header search: the drawer, or for a role that cannot open it, the list narrowed to the driver.
  useOpenFromLink(list.data?.drivers, (x) => (canManage || canApproveUpi || canVerifyUpi ? setTarget(x) : table.setQ(x.name)));

  if (list.loading && !list.data)
    return (
      <div className="p-4">
        <Skeleton />
      </div>
    );
  if (list.error)
    return (
      <EmptyState
        title="Couldn't load drivers"
        action={
          <Button variant="secondary" onClick={list.reload}>
            Try again
          </Button>
        }
      >
        {list.error}
      </EmptyState>
    );
  const all = list.data?.drivers ?? [];
  const rows = table.rows;

  return (
    <>
      <ListTools
        label="Search drivers"
        placeholder="Search name, mobile, licence or status"
        q={table.q}
        onSearch={table.setQ}
        showInactive={showInactive}
        onShowInactive={setShowInactive}
        count={`${rows.length} driver${rows.length === 1 ? '' : 's'}`}
      />
      {all.length > 0 && rows.length === 0 ? (
        <NoMatch q={table.q} />
      ) : all.length === 0 ? (
        <EmptyState
          title="No drivers yet"
          action={canManage ? <Button onClick={() => setTarget('new')}>Add a driver</Button> : undefined}
        >
          Drivers get the shipment, LR and status buttons on WhatsApp. You can also invite a driver to the app.
        </EmptyState>
      ) : (
        <DataTable
          label="Drivers"
          cards="compact"
          sort={table.sort}
          dir={table.dir}
          onSort={table.onSort}
          headers={[
            { label: 'Name', sort: 'name' },
            { label: 'Licence', sort: 'licence' },
            'UPI for advances',
            'Current shipment',
            { label: 'Status', sort: 'status' },
            'App',
            { label: 'Open', srOnly: true },
          ]}
        >
          {rows.map((x) => {
            const ui = DRIVER_STATUS_UI[x.status];
            return (
              <tr key={x.id} className={x.isActive ? '' : 'text-ink-muted'}>
                <td data-slot="title" className={td}>
                  <div className="font-semibold">{x.name}</div>
                  <div className={`${nowrap} text-xs text-ink-muted`}>
                    <PhoneLink phone={x.phone} /> · {LANGUAGE_LABELS[x.language] ?? x.language}
                  </div>
                </td>
                <td data-slot="fact" className={td} data-label="Licence">
                  <div>
                    <div className={`${nowrap} ${x.licenceState === 'EXPIRED' ? 'font-semibold text-tone-danger' : x.licenceState === 'EXPIRING' ? 'font-semibold text-tone-action' : ''}`}>
                      {x.licenceClass ?? '—'} · {x.licenceState === 'EXPIRED' ? 'Expired' : x.licenceState === 'EXPIRING' ? 'Expiring' : 'Valid to'}{' '}
                      {prettyDate(x.licenceExpiry)}
                    </div>
                    <div className="text-xs text-ink-muted tabular">{x.licenceNumber ?? 'Number missing'}</div>
                  </div>
                </td>
                <td data-slot="fact" className={td} data-label="UPI">
                  <UpiCell x={x} />
                </td>
                <td data-slot="fact" className={`${td} ${nowrap}`} data-label="Current shipment">{x.currentTrip ?? '—'}</td>
                <td data-slot="status" className={td}>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                  {x.status === 'BLOCKED' && <div className="mt-1 text-xs text-ink-muted">{x.note}</div>}
                  {x.onLeave && <div className="mt-1 text-xs text-ink-muted">On leave {x.onLeave}</div>}
                </td>
                <td data-slot="fact" className={td} data-label="App">
                  <Chip tone={DRIVER_LOGIN_UI[x.login].tone}>{DRIVER_LOGIN_UI[x.login].label}</Chip>
                </td>
                <td data-slot="actions" className={`${td} text-right`}>
                  {(canManage || canApproveUpi || canVerifyUpi) && (
                    <Button size="sm" variant="ghost" onClick={() => setTarget(x)} aria-label={`Open ${x.name}`}>
                      {canManage ? 'Edit' : 'Open'}
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}
      <DriverDrawer
        target={target}
        canManage={canManage}
        canInviteApp={canInviteApp}
        canApproveUpi={canApproveUpi}
        canVerifyUpi={canVerifyUpi}
        onClose={() => setTarget(null)}
        onSaved={list.reload}
      />
    </>
  );
}
