'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { adminApi, errorText } from '@/utils/admin.utils';
import type { AuditResult } from '@/types/admin.types';

const words = (a: string) => a.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Everything DigitRell staff did (writes and support views), newest first. Both roles can read; secrets never reach this page. */
export function AuditPage() {
  const [f, setF] = useState({ staff: '', company: '', action: '', from: '', to: '' });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditResult | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page) });
    for (const [k, v] of Object.entries(applied)) if (v) qs.set(k, v);
    try {
      setData(await adminApi<AuditResult>(`/audit?${qs}`));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, [applied, page]);
  useEffect(() => {
    void load();
  }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Audit" subtitle="Every staff action and support view, with who did it and why." />
      <Card className="flex flex-col gap-4 p-5">
        <form
          className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setApplied(f);
          }}
        >
          <SelectField label="Staff" value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })} data-testid="audit-staff">
            <option value="">Everyone</option>
            {data?.filters.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Action" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} data-testid="audit-action">
            <option value="">All actions</option>
            {data?.filters.actions.map((a) => (
              <option key={a} value={a}>
                {words(a)}
              </option>
            ))}
          </SelectField>
          <TextField label="Company id" optional value={f.company} onChange={(e) => setF({ ...f, company: e.target.value.trim() })} placeholder="Copy it from an account page" data-testid="audit-company" />
          <TextField label="From" type="date" optional value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} data-testid="audit-from" />
          <TextField label="To" type="date" optional value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} data-testid="audit-to" />
          <Button type="submit" data-testid="audit-apply">
            Apply filters
          </Button>
        </form>
        {error && (
          <p role="alert" className="text-sm font-semibold text-tone-danger">
            {error}
          </p>
        )}
        {!data && !error && <Skeleton lines={5} />}
        {data && data.entries.length === 0 && <EmptyState title="Nothing matches">Try a wider date range or fewer filters.</EmptyState>}
        {data && data.entries.length > 0 && (
          <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Audit entries">
            <table className="w-full min-w-[760px] text-left text-sm" data-testid="audit-table">
              <thead className="border-b border-line text-xs text-ink-muted">
                <tr>
                  {['When (IST)', 'Staff', 'Action', 'Company', 'Reason'].map((h) => (
                    <th key={h} className="px-3 py-2.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={e.id} className="border-b border-line align-top last:border-0" data-testid="audit-row">
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted">{when(e.at)}</td>
                    <td className="px-3 py-2.5 font-semibold">{e.staff}</td>
                    <td className="px-3 py-2.5">{words(e.action)}</td>
                    <td className="px-3 py-2.5">{e.company ?? '—'}</td>
                    <td className="px-3 py-2.5">{e.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-ink-muted">
              {data.total} entries, page {data.page} of {pages}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
