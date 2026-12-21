'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { prettyPhone, prettyDate } from '@/utils/format.utils';
import { LANGUAGE_LABELS } from '@/constants/master.constants';
import { DRIVER_LOGIN_UI, DRIVER_STATUS_UI } from '@/constants/carrier.constants';
import type { Driver } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { DataTable, td } from '@/components/masters/Table';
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

  if (list.loading && !list.data)
    return (
      <div className="p-5">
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
  const rows = list.data?.drivers ?? [];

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
        <EmptyState
          title="No drivers yet"
          action={canManage ? <Button onClick={() => setTarget('new')}>Add a driver</Button> : undefined}
        >
          Drivers get the shipment, LR and status buttons on WhatsApp. You can also invite a driver to the app.
        </EmptyState>
      ) : (
        <DataTable
          label="Drivers"
          headers={['Name', 'Mobile', 'Licence', 'Language', 'UPI for advances', 'Current shipment', 'Status', 'App', '']}
        >
          {rows.map((x) => {
            const ui = DRIVER_STATUS_UI[x.status];
            return (
              <tr key={x.id} className={x.isActive ? '' : 'text-ink-muted'}>
                <td className={`${td} font-semibold`}>{x.name}</td>
                <td className={`${td} whitespace-nowrap`}>{prettyPhone(x.phone)}</td>
                <td className={`${td} whitespace-nowrap`}>
                  <div>
                    {x.licenceClass ?? '—'} · {x.licenceState === 'EXPIRED' ? 'Expired' : 'Valid to'}{' '}
                    {prettyDate(x.licenceExpiry)}
                  </div>
                  <div className="text-xs text-ink-muted tabular">{x.licenceNumber ?? 'Number missing'}</div>
                </td>
                <td className={td}>{LANGUAGE_LABELS[x.language] ?? x.language}</td>
                <td className={td}>
                  <UpiCell x={x} />
                </td>
                <td className={td}>{x.currentTrip ?? '—'}</td>
                <td className={td}>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                  {x.status === 'BLOCKED' && <div className="mt-1 text-xs text-ink-muted">{x.note}</div>}
                  {x.onLeave && <div className="mt-1 text-xs text-ink-muted">On leave {x.onLeave}</div>}
                </td>
                <td className={td}>
                  <Chip tone={DRIVER_LOGIN_UI[x.login].tone}>{DRIVER_LOGIN_UI[x.login].label}</Chip>
                </td>
                <td className={`${td} text-right`}>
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
