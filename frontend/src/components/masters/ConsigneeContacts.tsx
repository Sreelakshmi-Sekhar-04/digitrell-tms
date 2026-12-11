'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { FormError } from '@/hooks/useDrawerForm';
import { CONTACT_ROLE_LABEL } from '@/constants/master.constants';
import { prettyPhone } from '@/utils/format.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { ConsigneeContact } from '@/types/master.types';

type Form = { name: string; role: string; designation: string; phone: string; email: string };
const EMPTY: Form = { name: '', role: 'RECEIVING', designation: '', phone: '', email: '' };

/** People at the consignee: receiving, accounts or other. The receiving contact is picked on a shipment. */
export function ConsigneeContacts({
  consigneeId,
  contacts,
  canManage,
  onChanged,
}: {
  consigneeId: string;
  contacts: ConsigneeContact[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<ConsigneeContact | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = (c: ConsigneeContact | 'new') => {
    setEditing(c);
    setForm(
      c === 'new'
        ? EMPTY
        : { name: c.name, role: c.role, designation: c.designation ?? '', phone: c.phone ?? '', email: c.email ?? '' },
    );
    setErrors({});
    setFormError('');
  };
  const call = async (method: string, path: string, json: unknown, done: string) => {
    setBusy(true);
    setFormError('');
    try {
      await api(`/consignees/${consigneeId}/contacts${path}`, { method, json });
      toast({ tone: 'success', title: done });
      setEditing(null);
      onChanged();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };
  const f = (k: keyof Form, label: string, extra: Record<string, unknown> = {}) => (
    <TextField
      label={label}
      value={form[k]}
      onChange={(e) => {
        setForm({ ...form, [k]: e.target.value });
        setErrors({ ...errors, [k]: '' });
      }}
      error={errors[k]}
      autoComplete="off"
      {...extra}
    />
  );

  return (
    <div className="flex flex-col gap-3">
      {contacts.length === 0 && editing !== 'new' && <p className="text-sm">No contacts yet.</p>}
      {contacts.map((c) => (
        <div key={c.id} className={`rounded-xl border border-line px-3.5 py-3 text-sm ${c.isActive ? '' : 'text-ink-muted'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>{c.name}</strong> <Chip tone="neutral">{CONTACT_ROLE_LABEL[c.role] ?? c.role}</Chip>
            </span>
            <span className="flex items-center gap-2">
              {!c.isActive && <Chip tone="neutral">Deactivated</Chip>}
              {canManage && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => open(c)}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => call('PATCH', `/${c.id}`, { isActive: !c.isActive }, c.isActive ? 'Contact deactivated.' : 'Contact reactivated.')}
                  >
                    {c.isActive ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </>
              )}
            </span>
          </div>
          <div className="text-ink-muted">
            {[c.designation, c.phone ? prettyPhone(c.phone) : null, c.email].filter(Boolean).join(' · ') || 'No details'}
          </div>
        </div>
      ))}
      {editing && (
        <div className="flex flex-col gap-3 rounded-xl bg-brand-soft p-4">
          <FormError message={formError} />
          {f('name', 'Name', { required: true })}
          <SelectField label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} error={errors.role}>
            {Object.entries(CONTACT_ROLE_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {f('designation', 'Designation', { optional: true })}
            {f('phone', 'Mobile', { optional: true, inputMode: 'tel' })}
          </div>
          {f('email', 'Email', { optional: true, type: 'email' })}
          <div className="flex gap-2">
            <Button
              loading={busy}
              onClick={() => (editing === 'new' ? call('POST', '', form, 'Contact added.') : call('PATCH', `/${editing.id}`, form, 'Contact saved.'))}
            >
              Save contact
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {canManage && !editing && (
        <Button variant="secondary" className="self-start" onClick={() => open('new')}>
          Add contact
        </Button>
      )}
    </div>
  );
}
