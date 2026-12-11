'use client';

import { useEffect, useState } from 'react';
import { useApi } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { LOGIN_STATUS_UI } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { DataTable, td } from '@/components/masters/Table';
import { ConsigneeDrawer } from '@/components/masters/ConsigneeDrawer';
import type { Consignee } from '@/types/master.types';

export function ConsigneesTab({ canCreate, canUpdate, addSignal }: { canCreate: boolean; canUpdate: boolean; addSignal: number }) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Consignee | 'new' | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);
  const list = useApi<{ consignees: Consignee[] }>(
    `/consignees?includeInactive=${showInactive}${debounced ? `&q=${encodeURIComponent(debounced)}` : ''}`,
  );
  useEffect(() => {
    if (addSignal > 0 && canCreate) setEditing('new');
  }, [addSignal, canCreate]);

  const rows = list.data?.consignees ?? [];
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-3">
        <div className="w-full max-w-sm">
          <TextField
            label="Search consignees"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, contact, mobile, email, city or CN number"
          />
        </div>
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
      {list.loading && !list.data ? (
        <div className="p-5">
          <Skeleton />
        </div>
      ) : list.error ? (
        <EmptyState
          title="Couldn't load consignees"
          action={
            <Button variant="secondary" onClick={list.reload}>
              Try again
            </Button>
          }
        >
          {list.error}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState
          title={debounced ? 'No consignee matches' : 'No consignees yet'}
          action={!debounced && canCreate ? <Button onClick={() => setEditing('new')}>Add consignee</Button> : undefined}
        >
          {debounced ? 'Try another name, mobile or city.' : 'Save the people who receive your goods once; shipments then pick them from a list.'}
        </EmptyState>
      ) : (
        <DataTable label="Consignees" headers={['ID', 'Name', 'Contact', 'City', 'Portal login', 'Shipments', 'Status', '']}>
          {rows.map((c) => {
            const ui = LOGIN_STATUS_UI[c.loginStatus] ?? LOGIN_STATUS_UI.NONE;
            return (
              <tr key={c.id} className={c.isActive ? '' : 'text-ink-muted'}>
                <td className={`${td} whitespace-nowrap`}>{c.number}</td>
                <td className={`${td} font-semibold`}>{c.name}</td>
                <td className={td}>
                  {c.contactName || c.phone || c.email ? (
                    <>
                      <div>{c.contactName ?? ''}</div>
                      <div className="text-xs text-ink-muted">{c.phone ? prettyPhone(c.phone) : c.email}</div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={td}>{c.city || '—'}</td>
                <td className={td}>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                </td>
                <td className={td}>{c.shipments}</td>
                <td className={td}>{c.isActive ? <Chip tone="success">Active</Chip> : <Chip tone="neutral">Deactivated</Chip>}</td>
                <td className={`${td} text-right`}>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c)} aria-label={`${canUpdate ? 'Edit' : 'View'} ${c.name}`}>
                    {canUpdate ? 'Edit' : 'View'}
                  </Button>
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}
      <ConsigneeDrawer
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          list.reload();
        }}
        onLoginsChanged={list.reload}
      />
    </>
  );
}
