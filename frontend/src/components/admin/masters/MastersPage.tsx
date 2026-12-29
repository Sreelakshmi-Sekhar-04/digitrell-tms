'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { adminApi, errorText, fieldErrors } from '@/utils/admin.utils';
import type { BodyTypeRow, MastersResult, TruckTypeRow } from '@/types/admin.types';
import { useAdminAuth } from '../AdminAuth';
import { ReasonDialog } from '../ReasonDialog';

type Group = 'truck-types' | 'body-types';
type Dlg =
  | { kind: 'truck-add' }
  | { kind: 'truck-edit'; row: TruckTypeRow }
  | { kind: 'body-add' }
  | { kind: 'body-rename'; row: BodyTypeRow }
  | { kind: 'toggle'; group: Group; id: string; label: string; active: boolean }
  | { kind: 'delete'; group: Group; id: string; label: string };

const kg = (n: number | null) => (n == null ? '' : String(n));
const tonnes = (n: number) => `${(n / 1000).toFixed(1)} T`;
const capacity = (t: TruckTypeRow) => {
  const { capacityMinKg: lo, capacityMaxKg: hi } = t;
  if (lo == null && hi == null) return t.capacityNote ?? '—';
  if (lo === hi) return tonnes(hi!);
  return `${tonnes((lo ?? hi)!)} to ${tonnes((hi ?? lo)!)}`;
};
const Head = ({ cols }: { cols: string[] }) => (
  <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
    <tr>
      {cols.map((h) => (
        <th key={h} className="px-3 py-2.5 font-semibold">
          {h}
        </th>
      ))}
    </tr>
  </thead>
);

/** Central truck types and body types (database tables every company reads). Staff of both roles see them; platform admins change them with a reason. */
export function MastersPage() {
  const { staff } = useAdminAuth();
  const toast = useToast();
  const canWrite = staff?.role === 'PLATFORM_ADMIN';
  const [data, setData] = useState<MastersResult | null>(null);
  const [error, setError] = useState('');
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [f, setF] = useState({ name: '', label: '', min: '', max: '', note: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setData(await adminApi<MastersResult>('/masters'));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const open = (d: Dlg) => {
    setErrs({});
    const blank = { name: '', label: '', min: '', max: '', note: '' };
    if (d.kind === 'truck-edit') setF({ name: d.row.name, label: d.row.label, min: kg(d.row.capacityMinKg), max: kg(d.row.capacityMaxKg), note: d.row.capacityNote ?? '' });
    else if (d.kind === 'body-rename') setF({ ...blank, name: d.row.name });
    else setF(blank);
    setDlg(d);
  };

  const submit = async (reason: string) => {
    if (!dlg) return;
    const num = (s: string) => (s.trim() === '' ? null : Number(s));
    const truck = { label: f.label, capacityMinKg: num(f.min), capacityMaxKg: num(f.max), capacityNote: f.note || null };
    try {
      if (dlg.kind === 'truck-add') await adminApi('/masters/truck-types', { method: 'POST', json: { name: f.name, ...truck, reason } });
      else if (dlg.kind === 'truck-edit') await adminApi(`/masters/truck-types/${dlg.row.id}`, { method: 'PATCH', json: { ...truck, reason } });
      else if (dlg.kind === 'body-add') await adminApi('/masters/body-types', { method: 'POST', json: { name: f.name, reason } });
      else if (dlg.kind === 'body-rename') await adminApi(`/masters/body-types/${dlg.row.id}`, { method: 'PATCH', json: { name: f.name, reason } });
      else if (dlg.kind === 'toggle') await adminApi(`/masters/${dlg.group}/${dlg.id}`, { method: 'PATCH', json: { isActive: dlg.active, reason } });
      else await adminApi(`/masters/${dlg.group}/${dlg.id}`, { method: 'DELETE', json: { reason } });
      toast({ tone: 'success', title: 'Saved.' });
      setDlg(null);
      await load();
    } catch (e) {
      setErrs(fieldErrors(e));
      return Object.keys(fieldErrors(e)).length ? 'Please fix the highlighted fields.' : errorText(e);
    }
  };

  const title = !dlg
    ? ''
    : dlg.kind === 'truck-add'
      ? 'Add a truck type'
      : dlg.kind === 'truck-edit'
        ? `Edit ${dlg.row.label}`
        : dlg.kind === 'body-add'
          ? 'Add a body type'
          : dlg.kind === 'body-rename'
            ? `Rename ${dlg.row.name}`
            : dlg.kind === 'toggle'
              ? `${dlg.active ? 'Switch on' : 'Switch off'} ${dlg.label}`
              : `Delete ${dlg.label}`;
  const intro =
    dlg?.kind === 'delete'
      ? 'This removes it for good. It is only possible while no record uses it.'
      : dlg?.kind === 'toggle' && !dlg.active
        ? 'It is no longer offered for new records. Records that already hold it keep it.'
        : undefined;
  const used = (n: number) => `${n} record${n === 1 ? '' : 's'}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Masters" subtitle="Truck types and body types every company picks from. Switch a type off first to delete it or to rename a body type. A type that records already use can be switched off but never renamed or deleted." />
      {error && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {error}
        </p>
      )}
      {!data && !error && <Skeleton lines={5} />}
      {data && (
        <>
          <Card className="flex flex-col gap-3 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold">Truck types</h2>
              {canWrite && (
                <Button size="sm" onClick={() => open({ kind: 'truck-add' })} data-testid="truck-add">
                  Add truck type
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm" data-testid="truck-table">
                <Head cols={['Label', 'Name', 'Capacity', 'Used on', 'Status', '']} />
                <tbody>
                  {data.truckTypes.map((t) => (
                    <tr key={t.id} className="border-b border-line last:border-0" data-testid="truck-row">
                      <td className="px-3 py-2.5 font-semibold">{t.label}</td>
                      <td className="px-3 py-2.5 text-ink-muted">{t.name}</td>
                      <td className="px-3 py-2.5">{capacity(t)}</td>
                      <td className="px-3 py-2.5">{used(t.inUse)}</td>
                      <td className="px-3 py-2.5">
                        <Chip tone={t.isActive ? 'success' : 'neutral'}>{t.isActive ? 'Offered' : 'Switched off'}</Chip>
                      </td>
                      <td className="px-3 py-2.5">
                        {canWrite && (
                          <div className="flex flex-wrap justify-end gap-2">
                            <Button size="sm" variant="secondary" onClick={() => open({ kind: 'truck-edit', row: t })}>
                              Edit
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => open({ kind: 'toggle', group: 'truck-types', id: t.id, label: t.label, active: !t.isActive })}>
                              {t.isActive ? 'Switch off' : 'Switch on'}
                            </Button>
                            {t.inUse === 0 && !t.isActive && (
                              <Button size="sm" variant="secondary" onClick={() => open({ kind: 'delete', group: 'truck-types', id: t.id, label: t.label })}>
                                Delete
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card className="flex flex-col gap-3 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold">Body types</h2>
              {canWrite && (
                <Button size="sm" onClick={() => open({ kind: 'body-add' })} data-testid="body-add">
                  Add body type
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm" data-testid="body-table">
                <Head cols={['Name', 'Used on', 'Status', '']} />
                <tbody>
                  {data.bodyTypes.map((b) => (
                    <tr key={b.id} className="border-b border-line last:border-0" data-testid="body-row">
                      <td className="px-3 py-2.5 font-semibold">{b.name}</td>
                      <td className="px-3 py-2.5">{used(b.inUse)}</td>
                      <td className="px-3 py-2.5">
                        <Chip tone={b.isActive ? 'success' : 'neutral'}>{b.isActive ? 'Offered' : 'Switched off'}</Chip>
                      </td>
                      <td className="px-3 py-2.5">
                        {canWrite && (
                          <div className="flex flex-wrap justify-end gap-2">
                            {b.inUse === 0 && !b.isActive && (
                              <Button size="sm" variant="secondary" onClick={() => open({ kind: 'body-rename', row: b })}>
                                Rename
                              </Button>
                            )}
                            <Button size="sm" variant="secondary" onClick={() => open({ kind: 'toggle', group: 'body-types', id: b.id, label: b.name, active: !b.isActive })}>
                              {b.isActive ? 'Switch off' : 'Switch on'}
                            </Button>
                            {b.inUse === 0 && !b.isActive && (
                              <Button size="sm" variant="secondary" onClick={() => open({ kind: 'delete', group: 'body-types', id: b.id, label: b.name })}>
                                Delete
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {!canWrite && <p className="text-xs text-ink-muted">Support staff can read the masters. Ask a platform admin to change them.</p>}
        </>
      )}
      <ReasonDialog open={!!dlg} title={title} intro={intro} confirmLabel="Save" onClose={() => setDlg(null)} onConfirm={submit}>
        {(dlg?.kind === 'truck-add' || dlg?.kind === 'body-add' || dlg?.kind === 'body-rename') && (
          <TextField label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} help={dlg.kind === 'truck-add' ? 'Stored on records, so it cannot be changed later.' : undefined} data-testid="master-name" />
        )}
        {(dlg?.kind === 'truck-add' || dlg?.kind === 'truck-edit') && (
          <>
            <TextField label="Label" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} error={errs.label} data-testid="master-label" />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Capacity min (kg)" inputMode="numeric" optional value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} error={errs.capacityMinKg} />
              <TextField label="Capacity max (kg)" inputMode="numeric" optional value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} error={errs.capacityMaxKg} />
            </div>
            <TextField label="Capacity note" optional value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Based on configuration" />
          </>
        )}
      </ReasonDialog>
    </div>
  );
}
