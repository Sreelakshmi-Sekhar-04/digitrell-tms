'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { formErrors, useApi } from '@/hooks/useApi';
import { FormError } from '@/hooks/useDrawerForm';
import { consigneeToForm } from '@/utils/master.utils';
import { EMPTY_CONSIGNEE_FORM } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { ConsigneeLogins } from '@/components/masters/ConsigneeLogins';
import type { Address, Consignee, ConsigneeForm } from '@/types/master.types';

type Duplicate = { id: string; number: string; name: string; isActive: boolean };

interface Props {
  /** null = closed, 'new' = add, a row = edit. */
  target: Consignee | 'new' | null;
  onClose: () => void;
  /** The saved consignee (created or edited). */
  onSaved: (c: Consignee, created: boolean) => void;
  /** Duplicate found and the user chose "Use existing". */
  onUseExisting?: (dup: Duplicate) => void;
  /** A login was given or removed (the list's counts are stale). */
  onLoginsChanged?: () => void;
  /** Prefill for a new one (e.g. what was typed in the booking picker). */
  initialName?: string;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3.5 border-t border-line-faint pt-4 first:border-t-0 first:pt-0">
      <legend className="mb-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Add or edit a consignee; the same drawer is used on Master data and inside the booking form. */
export function ConsigneeDrawer({ target, onClose, onSaved, onUseExisting, onLoginsChanged, initialName }: Props) {
  const { user } = useAuth();
  const toast = useToast();
  const addresses = useApi<{ addresses: Address[] }>(target ? '/addresses' : null);
  const [form, setForm] = useState<ConsigneeForm>(EMPTY_CONSIGNEE_FORM);
  const [initial, setInitial] = useState<ConsigneeForm>(EMPTY_CONSIGNEE_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [dup, setDup] = useState<Duplicate | null>(null);
  const [busy, setBusy] = useState(false);
  const current = target && target !== 'new' ? target : null;

  useEffect(() => {
    if (!target) return;
    const f = target === 'new' ? { ...EMPTY_CONSIGNEE_FORM, name: initialName ?? '' } : consigneeToForm(target);
    setForm(f);
    setInitial(target === 'new' ? EMPTY_CONSIGNEE_FORM : f);
    setErrors({});
    setFormError('');
    setDup(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const set = (k: keyof ConsigneeForm, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
    setDup(null);
  };

  const submit = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setFormError('');
    setDup(null);
    try {
      const { consignee } = await api<{ consignee: Consignee }>(current ? `/consignees/${current.id}` : '/consignees', {
        method: current ? 'PATCH' : 'POST',
        json: body,
      });
      toast({ tone: 'success', title: done });
      onSaved(consignee, !current);
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
      if (err instanceof ApiError && err.body.code === 'DUPLICATE_CONSIGNEE' && err.body.duplicateOf) setDup(err.body.duplicateOf);
    } finally {
      setBusy(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    submit(form, current ? 'Consignee saved.' : `${form.name || 'Consignee'} added.`);
  };

  const field = (k: keyof ConsigneeForm, label: string, extra: Record<string, unknown> = {}) => (
    <TextField label={label} value={form[k]} onChange={(e) => set(k, e.target.value)} error={errors[k]} autoComplete="off" {...extra} />
  );

  return (
    <Drawer
      open={target !== null}
      title={current ? 'Edit consignee' : 'Add consignee'}
      subtitle={current ? current.number : 'Only the name and a mobile or email are needed.'}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button type="submit" loading={busy}>
            Save consignee
          </Button>
          {current && can(user, 'consignee.update') && (
            <Button
              variant={current.isActive ? 'danger' : 'secondary'}
              disabled={busy}
              onClick={() =>
                submit({ isActive: !current.isActive }, current.isActive ? `${current.name} deactivated.` : `${current.name} reactivated.`)
              }
            >
              {current.isActive ? 'Deactivate' : 'Reactivate'}
            </Button>
          )}
        </>
      }
    >
      <FormError message={formError} />
      {dup && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-tone-progress-bg px-4 py-3 text-sm text-[#0B3F60]">
          <span>
            {dup.name} ({dup.number}) already exists{dup.isActive ? '' : ' but is deactivated'}.
          </span>
          {onUseExisting && dup.isActive && (
            <Button size="sm" variant="secondary" onClick={() => onUseExisting(dup)}>
              Use existing
            </Button>
          )}
        </div>
      )}
      <Group title="Basic">
        {field('name', 'Consignee or company name', { required: true })}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {field('contactName', 'Contact person', { optional: true })}
          {field('phone', 'Mobile', { inputMode: 'tel', placeholder: '98765 43210', help: 'A mobile or an email is needed.' })}
          {field('email', 'Email', { type: 'email' })}
          {field('altPhone', 'Alternate mobile', { optional: true, inputMode: 'tel' })}
        </div>
      </Group>
      <Group title="Address">
        {field('line1', 'Address line 1', { optional: true })}
        {field('line2', 'Address line 2', { optional: true })}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {field('city', 'City', { optional: true })}
          {field('state', 'State', { optional: true })}
          {field('postalCode', 'PIN code', { optional: true, inputMode: 'numeric' })}
          {field('country', 'Country', { optional: true })}
        </div>
      </Group>
      <Group title="Delivery location">
        <SelectField
          label="Default drop address"
          optional
          value={form.defaultAddressId}
          onChange={(e) => set('defaultAddressId', e.target.value)}
          error={errors.defaultAddressId}
          help="Filled in as the drop when you pick this consignee while booking."
        >
          <option value="">None</option>
          {(addresses.data?.addresses ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}, {a.city}
            </option>
          ))}
        </SelectField>
        {field('deliveryNotes', 'Delivery location details', { optional: true, placeholder: 'e.g. Gate 3, unloading 9 am to 5 pm' })}
      </Group>
      {current && (
        <ConsigneeLogins
          consigneeId={current.id}
          canManage={can(user, 'consignee.manage_access')}
          onChanged={() => onLoginsChanged?.()}
        />
      )}
    </Drawer>
  );
}
