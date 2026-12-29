'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { prettyDate } from '@/utils/format.utils';
import { GST_OPTION_LABELS } from '@/constants/carrier.constants';
import type { CarrierProfile, ProfileForm } from '@/types/carrier.types';
import { profileToForm } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { LocationField } from '@/components/carrier/road/LocationField';
import { RadioCards } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';
import { FormError } from '@/hooks/useDrawerForm';
import { SaveBar, SettingsSection } from '@/components/carrier/SettingsSection';
import { Banner } from '@/components/ui/Banner';
import { LrSeriesCard } from '@/components/carrier/LrSeriesCard';

/** Company profile, tax and bank (carrier spec C3). The owner edits; others view. */
export function ProfileTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const res = useApi<{ profile: CarrierProfile }>('/carrier/profile');
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (res.data) setForm(profileToForm(res.data.profile));
  }, [res.data]);

  if (res.loading && !res.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  if (res.error || !res.data || !form)
    return (
      <EmptyState
        title="Couldn't load your profile"
        action={
          <Button variant="secondary" onClick={res.reload}>
            Try again
          </Button>
        }
      >
        {res.error}
      </EmptyState>
    );
  const p = res.data.profile;
  const dirty = JSON.stringify(form) !== JSON.stringify(profileToForm(p));
  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => {
    setForm((f) => ({ ...f!, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const body: Record<string, unknown> = { ...form };
      const out = await api<{ profile: CarrierProfile }>('/carrier/profile', { method: 'PUT', json: body });
      res.setData(out);
      toast({ tone: 'success', title: 'Profile saved.', text: 'Logged with your name and time.' });
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form onSubmit={save} noValidate className="flex flex-col">
        {(p.missing.length > 0 || formError) && (
          <div className="flex flex-col gap-2 px-4 pt-4">
            {p.missing.length > 0 && (
              <Banner tone="action">
                <strong>Still needed:</strong> {p.missing.join(', ')}. Shippers need these to pay your invoices.
              </Banner>
            )}
            <FormError message={formError} />
          </div>
        )}
        <fieldset disabled={!canManage} className="min-w-0">
          <SettingsSection title="Company and tax" description="Printed on LRs and invoices, and used on e-way bills.">
            <TextField label="Company name" value={p.name} readOnly help="Ask support to change the registered name." />
            <LocationField
              label="Registered address"
              optional
              value={form.address}
              onChange={(v) => set('address', v)}
              error={errors.address}
            />
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <TextField
                label="GSTIN"
                optional
                value={form.gstin}
                onChange={(e) => set('gstin', e.target.value.toUpperCase())}
                error={errors.gstin}
                placeholder="33ABCDE1234F1Z5"
              />
              <TextField
                label="PAN"
                optional
                value={form.pan}
                onChange={(e) => set('pan', e.target.value.toUpperCase())}
                error={errors.pan}
                placeholder="ABCDE1234F"
              />
            </div>
            <TextField
              label="Transporter ID (TRANS ID)"
              optional
              maxLength={15}
              value={form.transporterId}
              onChange={(e) => set('transporterId', e.target.value.toUpperCase())}
              error={errors.transporterId}
              placeholder="15 characters"
              help="Used on e-way bills you generate. If empty, your GSTIN is used."
            />
            <RadioCards
              label="GST on freight"
              options={Object.entries(GST_OPTION_LABELS).map(([value, label]) => ({ value, label }))}
              value={form.gstOption}
              onChange={(v) => set('gstOption', v)}
              error={errors.gstOption}
            />
            <label className="flex cursor-pointer items-start gap-3 rounded-card border border-line-strong px-3.5 py-3 text-sm">
              <input
                type="checkbox"
                checked={form.tdsDeclared}
                onChange={(e) => set('tdsDeclared', e.target.checked)}
                className="mt-0.5 h-[18px] w-[18px] accent-brand"
              />
              <span>
                <strong>We own 10 or fewer goods carriages (TDS declaration, section 194C)</strong>
                <span className="block text-sm text-ink-muted">
                  With this and your PAN, shippers don't deduct TDS.{' '}
                  {p.tdsDeclared && p.tdsDeclaredAt
                    ? `Declared on ${prettyDate(p.tdsDeclaredAt)}.`
                    : 'Renew it every financial year.'}
                </span>
              </span>
            </label>
            {errors.tdsDeclared && (
              <p role="alert" className="text-xs font-semibold text-tone-danger">
                {errors.tdsDeclared}
              </p>
            )}
          </SettingsSection>
          <SettingsSection title="Bank account for payments" description="Shippers pay your invoices here.">
              <TextField
                label="Account name"
                optional
                value={form.bankAccountName}
                onChange={(e) => set('bankAccountName', e.target.value)}
                error={errors.bankAccountName}
                help="Should match the name on your GSTIN."
              />
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <TextField
                  label="Account number"
                  optional
                  inputMode="numeric"
                  value={form.bankAccountNo}
                  onChange={(e) => set('bankAccountNo', e.target.value.replace(/[^\d]/g, ''))}
                  error={errors.bankAccountNo}
                />
                <TextField
                  label="IFSC"
                  optional
                  value={form.bankIfsc}
                  onChange={(e) => set('bankIfsc', e.target.value.toUpperCase())}
                  error={errors.bankIfsc}
                  placeholder="HDFC0001234"
                />
              </div>
          </SettingsSection>
        </fieldset>
        {!canManage ? (
          <p className="border-t border-line px-4 py-3 text-sm text-ink-muted">Only the owner can change the company profile.</p>
        ) : (
          dirty && (
            <SaveBar>
              <Button type="submit" loading={busy}>
                Save profile
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setForm(profileToForm(p));
                  setErrors({});
                  setFormError('');
                }}
              >
                Undo changes
              </Button>
              <span className="text-sm text-ink-muted">You have unsaved changes.</span>
            </SaveBar>
          )
        )}
      </form>
      <LrSeriesCard canManage={canManage} />
    </>
  );
}
