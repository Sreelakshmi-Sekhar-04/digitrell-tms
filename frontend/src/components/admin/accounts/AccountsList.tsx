'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { SelectField, TextField } from '@/components/ui/Field';
import { COMPANY_STATE_UI, COMPANY_STATUS_UI, COMPANY_TYPE_LABELS, STATE_FILTERS, WAITING_APPROVAL_UI } from '@/constants/admin.constants';
import { ago, adminApi, errorText } from '@/utils/admin.utils';
import type { CompanyRow } from '@/types/admin.types';
import { useAdminAuth } from '../AdminAuth';

/** Customer accounts: every shipper and carrier with its setup state and a little of what it does. */
export function AccountsList() {
  const { staff } = useAdminAuth();
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => {
      const p = new URLSearchParams();
      if (type) p.set('type', type);
      if (status) p.set('status', status);
      if (q.trim()) p.set('q', q.trim());
      adminApi<{ companies: CompanyRow[]; waitingApproval: number }>(`/companies?${p}`)
        .then((r) => {
          setRows(r.companies);
          setWaiting(r.waitingApproval);
          setError('');
        })
        .catch((e) => setError(errorText(e)));
    }, 250);
    return () => window.clearTimeout(t);
  }, [type, status, q]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Customer accounts"
        subtitle="Shipper and carrier companies on DigitRell, and how far their setup has got."
        actions={
          staff?.role === 'PLATFORM_ADMIN' && (
            <Link href="/admin/accounts/new" data-testid="new-account">
              <Button>Onboard a company</Button>
            </Link>
          )
        }
      />
      {waiting > 0 && status !== 'WAITING_APPROVAL' && (
        <p className="flex flex-wrap items-center gap-3 rounded-btn bg-brand-tint p-3 text-sm" data-testid="waiting-banner">
          <span>
            {waiting} {waiting === 1 ? 'carrier added by a shipper is' : 'carriers added by shippers are'} waiting for approval.
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setType('');
              setQ('');
              setStatus('WAITING_APPROVAL');
            }}
          >
            Show them
          </Button>
        </p>
      )}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_180px_220px]">
          <TextField label="Search" placeholder="Company name or GSTIN" value={q} onChange={(e) => setQ(e.target.value)} data-testid="accounts-search" />
          <SelectField label="Type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Shippers and carriers</option>
            <option value="SHIPPER">Shippers</option>
            <option value="CARRIER">Carriers</option>
          </SelectField>
          <SelectField label="State" value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATE_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </SelectField>
        </div>
      </Card>
      <Card className="overflow-x-auto">
        {error ? (
          <p role="alert" className="p-5 text-sm font-semibold text-tone-danger">
            {error}
          </p>
        ) : !rows ? (
          <div className="p-5">
            <Skeleton lines={5} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No companies match">Change the filters, or onboard a new company.</EmptyState>
        ) : (
          <table className="w-full min-w-[820px] text-left text-sm" data-testid="accounts-table">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                {['Company', 'Type', 'State', 'Setup', 'Users', 'Fleet', 'Shipments this month', 'Last activity'].map((h) => (
                  <th key={h} className="px-4 py-3 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-0 hover:bg-[#F6F8F7]" data-testid="account-row">
                  <td className="px-4 py-3">
                    <Link href={`/admin/accounts/${c.id}`} className="font-semibold text-brand-dark hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-xs text-ink-muted">{c.gstin ?? 'No GSTIN'}</div>
                  </td>
                  <td className="px-4 py-3">{COMPANY_TYPE_LABELS[c.type]}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {c.waitingApproval ? (
                        <Chip tone={WAITING_APPROVAL_UI.tone}>{WAITING_APPROVAL_UI.label}</Chip>
                      ) : (
                        <>
                          <Chip tone={COMPANY_STATE_UI[c.state].tone}>{COMPANY_STATE_UI[c.state].label}</Chip>
                          {c.state !== 'SUSPENDED' && c.status === 'INVITED' && <Chip tone={COMPANY_STATUS_UI.INVITED.tone}>Invited</Chip>}
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink-muted">
                    {c.checklist.done} of {c.checklist.total} steps
                  </td>
                  <td className="px-4 py-3">{c.users}</td>
                  <td className="px-4 py-3">{c.type === 'CARRIER' ? `${c.trucks} trucks, ${c.drivers} drivers` : '—'}</td>
                  <td className="px-4 py-3">{c.shipmentsThisMonth}</td>
                  <td className="px-4 py-3 text-ink-muted">{ago(c.lastActivity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
