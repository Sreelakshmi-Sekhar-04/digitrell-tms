'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { EMPTY_CONSIGNEE_FORM, LOGIN_STATE_LABEL } from '@/constants/consignee.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { DataTable, td } from '@/components/masters/Table';
import { ConsigneeFormFields } from '@/components/masters/ConsigneeFormFields';
import { ConsigneeLoginPanel } from '@/components/masters/ConsigneeLoginPanel';
import type { Consignee, ConsigneeForm } from '@/types/consignee.types';

const toForm = (c: Consignee): ConsigneeForm => ({
  name: c.name,
  contactName: c.contactName ?? '',
  email: c.email ?? '',
  mobile: c.mobile ?? '',
  altPhone: c.altPhone ?? '',
  line1: c.line1 ?? '',
  line2: c.line2 ?? '',
  city: c.city ?? '',
  state: c.state ?? '',
  country: c.country ?? 'India',
  postalCode: c.postalCode ?? '',
  deliveryNotes: c.deliveryNotes ?? '',
});

/** Master data → Consignees: who receives the shipper's cargo, with optional login to the consignee app. */
export function ConsigneesTab({ addSignal, canManageLogins }: { addSignal: number; canManageLogins: boolean }) {
  const [showInactive, setShowInactive] = useState(false);
  const [q, setQ] = useState('');
  const list = useApi<{ consignees: Consignee[] }>(`/consignees?includeInactive=${showInactive}&q=${encodeURIComponent(q)}`);
  const toast = useToast();
  const [editing, setEditing] = useState<Consignee | 'new' | null>(null);
  const [form, setForm] = useState<ConsigneeForm>(EMPTY_CONSIGNEE_FORM);
  const [initial, setInitial] = useState<ConsigneeForm>(EMPTY_CONSIGNEE_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = (c: Consignee | 'new') => {
    const f = c === 'new' ? EMPTY_CONSIGNEE_FORM : toForm(c);
    setForm(f);
    setInitial(f);
    setErrors({});
    setFormError('');
    setEditing(c);
  };
  useEffect(() => {
    if (addSignal > 0) open('new');
  }, [addSignal]);

  const submit = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setFormError('');
    try {
      const isNew = editing === 'new';
      await api(isNew ? '/consignees' : `/consignees/${(editing as Consignee).id}`, { method: isNew ? 'POST' : 'PATCH', json: body });
      toast({ tone: 'success', title: done });
      setEditing(null);
      list.reload();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    submit(form, editing === 'new' ? `${form.name || 'Consignee'} added.` : 'Consignee saved.');
  };

  const rows = list.data?.consignees ?? [];
  const current = editing && editing !== 'new' ? rows.find((r) => r.id === editing.id) ?? editing : null;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-3">
        <div className="w-full max-w-xs">
          <TextField label="Search consignees" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ID, city, phone" />
        </div>
        <label className="flex min-h-[36px] items-center gap-2 text-[13px] text-ink-muted">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="h-4 w-4 accent-brand" />
          Show deactivated
        </label>
      </div>
      {list.loading && !list.data ? (
        <div className="p-5">
          <Skeleton />
        </div>
      ) : list.error ? (
        <EmptyState title="Couldn't load consignees" action={<Button variant="secondary" onClick={list.reload}>Try again</Button>}>
          {list.error}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title={q ? 'No consignee matches' : 'No consignees yet'} action={<Button onClick={() => open('new')}>Add a consignee</Button>}>
          Save each receiver once; bookings then pick them from a list, and the consignee can confirm deliveries.
        </EmptyState>
      ) : (
        <DataTable label="Consignees" headers={['Consignee', 'City', 'Contact', 'Login', 'Status', '']}>
          {rows.map((c) => (
            <tr key={c.id} className={c.isActive ? '' : 'text-ink-muted'}>
              <td className={td}>
                <div className="font-semibold">{c.name}</div>
                <div className="text-xs text-ink-muted">{c.code}</div>
              </td>
              <td className={td}>{c.city ?? '—'}</td>
              <td className={td}>
                {c.contactName ?? ''}
                {c.contactName && c.mobile ? ' · ' : ''}
                {c.mobile ? prettyPhone(c.mobile) : ''}
              </td>
              <td className={td}>
                {c.login && c.loginEnabled ? <Chip tone={c.login.state === 'ACTIVE' ? 'success' : 'action'}>{LOGIN_STATE_LABEL[c.login.state]}</Chip> : <span className="text-ink-muted">No login</span>}
              </td>
              <td className={td}>{c.isActive ? <Chip tone="success">Active</Chip> : <Chip tone="neutral">Deactivated</Chip>}</td>
              <td className={`${td} text-right`}>
                <Button size="sm" variant="ghost" onClick={() => open(c)} aria-label={`Edit ${c.name}`}>
                  Edit
                </Button>
              </td>
            </tr>
          ))}
        </DataTable>
      )}

      <Drawer
        open={editing !== null}
        title={editing === 'new' ? 'Add consignee' : `Edit ${current?.code ?? 'consignee'}`}
        subtitle="Only the name and mobile are required. Duplicates by name, email or phone are refused."
        dirty={JSON.stringify(form) !== JSON.stringify(initial)}
        onClose={() => setEditing(null)}
        onSubmit={save}
        footer={
          <>
            <Button type="submit" loading={busy}>
              {editing === 'new' ? 'Save consignee' : 'Save changes'}
            </Button>
            {current && (
              <Button
                variant={current.isActive ? 'danger' : 'secondary'}
                disabled={busy}
                onClick={() => submit({ isActive: !current.isActive }, current.isActive ? `${current.name} deactivated.` : `${current.name} reactivated.`)}
              >
                {current.isActive ? 'Deactivate' : 'Reactivate'}
              </Button>
            )}
          </>
        }
      >
        {formError && (
          <p role="alert" className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]">
            {formError}
          </p>
        )}
        <ConsigneeFormFields form={form} errors={errors} onChange={(k, v) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: '' })); }} />
        {current && current.isActive && (
          <ConsigneeLoginPanel consignee={current} canManage={canManageLogins} onChanged={list.reload} />
        )}
      </Drawer>
    </>
  );
}
