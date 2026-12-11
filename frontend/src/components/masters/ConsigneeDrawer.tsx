'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { formErrors, useApi } from '@/hooks/useApi';
import { FormError } from '@/hooks/useDrawerForm';
import { consigneeToForm } from '@/utils/master.utils';
import { EMPTY_CONSIGNEE_FORM, GST_REG_TYPE_OPTIONS } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { ConsigneeLogins } from '@/components/masters/ConsigneeLogins';
import { ConsigneeLocations } from '@/components/masters/ConsigneeLocations';
import { ConsigneeContacts } from '@/components/masters/ConsigneeContacts';
import type { Address, Consignee, ConsigneeForm, ConsigneeFull, PossibleDuplicate } from '@/types/master.types';

type Duplicate = { id: string; number: string; name: string; isActive: boolean };
type Section = 'business' | 'tax' | 'address' | 'locations' | 'contacts' | 'more';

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

/** Which section each field lives in, to open the one with an error. */
const SECTION_OF: Record<string, Section> = {
  name: 'business', legalName: 'business', tradeName: 'business', businessType: 'business', contactName: 'business',
  designation: 'business', phone: 'business', email: 'business', altPhone: 'business',
  gstRegType: 'tax', gstin: 'tax', pan: 'tax', cin: 'tax', otherRegistration: 'tax',
  line1: 'address', line2: 'address', area: 'address', city: 'address', district: 'address', state: 'address', postalCode: 'address', country: 'address',
  paymentTerms: 'more', deliveryWindow: 'more', remarks: 'more', defaultAddressId: 'more', deliveryNotes: 'more',
};

/** Add or edit a consignee in sections; the same drawer is used on Master data and inside the booking form. */
export function ConsigneeDrawer({ target, onClose, onSaved, onUseExisting, onLoginsChanged, initialName }: Props) {
  const { user } = useAuth();
  const toast = useToast();
  const current = target && target !== 'new' ? target : null;
  const addresses = useApi<{ addresses: Address[] }>(target ? '/addresses' : null);
  const detail = useApi<{ consignee: ConsigneeFull }>(current ? `/consignees/${current.id}` : null);
  const [form, setForm] = useState<ConsigneeForm>(EMPTY_CONSIGNEE_FORM);
  const [initial, setInitial] = useState<ConsigneeForm>(EMPTY_CONSIGNEE_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [dup, setDup] = useState<Duplicate | null>(null);
  const [section, setSection] = useState<Section>('business');
  const [busy, setBusy] = useState(false);
  const canUpdate = can(user, 'consignee.update');

  useEffect(() => {
    if (!target) return;
    const f = target === 'new' ? { ...EMPTY_CONSIGNEE_FORM, name: initialName ?? '' } : consigneeToForm(target);
    setForm(f);
    setInitial(target === 'new' ? EMPTY_CONSIGNEE_FORM : f);
    setErrors({});
    setFormError('');
    setDup(null);
    setSection('business');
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
      const res = await api<{ consignee: Consignee; possibleDuplicates?: PossibleDuplicate[] }>(
        current ? `/consignees/${current.id}` : '/consignees',
        { method: current ? 'PATCH' : 'POST', json: body },
      );
      const same = res.possibleDuplicates ?? [];
      toast({
        tone: same.length ? 'info' : 'success',
        title: done,
        text: same.length
          ? `Possible duplicate: ${same.map((s) => `${s.name} (${s.number})`).join(', ')} has the same PAN. Check they are different registrations.`
          : undefined,
      });
      onSaved(res.consignee, !current);
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
      const first = Object.keys(fields).map((k) => SECTION_OF[k]).find(Boolean);
      if (first) setSection(first);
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
  const unregistered = form.gstRegType === 'UNREGISTERED';
  const saveFirst = <p className="rounded-xl bg-[#F1F4F3] px-4 py-3 text-sm text-ink-muted">Save the consignee first, then add it here.</p>;

  return (
    <Drawer
      open={target !== null}
      title={current ? 'Edit consignee' : 'Add consignee'}
      subtitle={current ? current.number : 'Only the name is needed. Add the rest when you have it.'}
      dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button type="submit" loading={busy}>
            Save consignee
          </Button>
          {current && canUpdate && (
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
      <div className="-mx-4">
        <Tabs
          label="Consignee sections"
          value={section}
          onChange={setSection}
          tabs={[
            { id: 'business', label: 'Business' },
            { id: 'tax', label: 'Tax and registration' },
            { id: 'address', label: 'Registered address' },
            { id: 'locations', label: 'Delivery locations', count: detail.data?.consignee.locations.filter((l) => l.isActive).length },
            { id: 'contacts', label: 'Contacts', count: detail.data?.consignee.contacts.filter((c) => c.isActive).length },
            { id: 'more', label: 'More' },
          ]}
        />
      </div>
      <div role="tabpanel" id={`panel-${section}`} aria-labelledby={`tab-${section}`} className="flex flex-col gap-3.5">
        {section === 'business' && (
          <>
            {field('name', 'Consignee or company name', { required: true })}
            {field('legalName', 'Legal name', { optional: true, help: 'As on the GST registration, if different.' })}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {field('tradeName', 'Trade name', { optional: true })}
              {field('businessType', 'Business type', { optional: true, placeholder: 'e.g. Retail, Wholesale' })}
              {field('contactName', 'Contact person', { optional: true })}
              {field('designation', 'Designation', { optional: true })}
              {field('phone', 'Mobile', { optional: true, inputMode: 'tel', placeholder: '98765 43210' })}
              {field('altPhone', 'Alternate mobile', { optional: true, inputMode: 'tel' })}
            </div>
            {field('email', 'Email', { optional: true, type: 'email' })}
          </>
        )}
        {section === 'tax' && (
          <>
            <SelectField label="GST registration" value={form.gstRegType} onChange={(e) => {
                set('gstRegType', e.target.value);
                if (e.target.value === 'UNREGISTERED') set('gstin', '');
              }} error={errors.gstRegType}>
              {GST_REG_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
            {field('gstin', 'GSTIN', {
              optional: true,
              disabled: unregistered,
              placeholder: '36AABCF4821K1ZN',
              maxLength: 15,
              help: unregistered ? 'An unregistered consignee has no GSTIN.' : 'Its state must match the registered address.',
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => set('gstin', e.target.value.toUpperCase().replace(/\s/g, '')),
            })}
            {field('pan', 'PAN', {
              optional: true,
              placeholder: 'AABCF4821K',
              maxLength: 10,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => set('pan', e.target.value.toUpperCase().replace(/\s/g, '')),
            })}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {field('cin', 'CIN', { optional: true, maxLength: 21 })}
              {field('otherRegistration', 'Other registration', { optional: true, placeholder: 'e.g. FSSAI, MSME' })}
            </div>
          </>
        )}
        {section === 'address' && (
          <>
            {field('line1', 'Address line 1', { optional: true })}
            {field('line2', 'Address line 2', { optional: true })}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {field('area', 'Area', { optional: true })}
              {field('city', 'City', { optional: true })}
              {field('district', 'District', { optional: true })}
              {field('state', 'State', { optional: true, placeholder: 'e.g. Telangana' })}
              {field('postalCode', 'PIN code', { optional: true, inputMode: 'numeric' })}
              {field('country', 'Country', { optional: true })}
            </div>
          </>
        )}
        {section === 'locations' &&
          (current ? (
            <ConsigneeLocations
              consigneeId={current.id}
              locations={detail.data?.consignee.locations ?? []}
              canManage={canUpdate}
              onChanged={() => {
                detail.reload();
                addresses.reload();
              }}
            />
          ) : (
            saveFirst
          ))}
        {section === 'contacts' &&
          (current ? (
            <ConsigneeContacts
              consigneeId={current.id}
              contacts={detail.data?.consignee.contacts ?? []}
              canManage={canUpdate}
              onChanged={detail.reload}
            />
          ) : (
            saveFirst
          ))}
        {section === 'more' && (
          <>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {field('paymentTerms', 'Payment terms', { optional: true })}
              {field('deliveryWindow', 'Delivery window', { optional: true, placeholder: 'e.g. Mon-Sat 9 am to 5 pm' })}
            </div>
            <SelectField
              label="Default drop address"
              optional
              value={form.defaultAddressId}
              onChange={(e) => set('defaultAddressId', e.target.value)}
              error={errors.defaultAddressId}
              help="Older setting. Delivery locations are picked on the booking."
            >
              <option value="">None</option>
              {(addresses.data?.addresses ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}, {a.city}
                </option>
              ))}
            </SelectField>
            {field('deliveryNotes', 'General delivery notes', { optional: true, placeholder: 'e.g. Gate 3, unloading 9 am to 5 pm' })}
            {field('remarks', 'Remarks', { optional: true })}
            {current && (
              <ConsigneeLogins
                consigneeId={current.id}
                canManage={can(user, 'consignee.manage_access')}
                onChanged={() => onLoginsChanged?.()}
              />
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}
