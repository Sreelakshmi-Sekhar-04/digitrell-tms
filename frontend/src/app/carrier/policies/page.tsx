'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors, useApi } from '@/hooks/useApi';
import { carrierRoleLabel, hasRole, policyToForm } from '@/utils/carrier.utils';
import { POLICY_AGENTS, POLICY_LEVELS } from '@/constants/carrier.constants';
import type { CarrierPolicy, PolicyAgent, PolicyForm } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { SaveBar, SettingsSection } from '@/components/carrier/SettingsSection';
import { Banner } from '@/components/ui/Banner';
import { SelectField, TextField } from '@/components/ui/Field';
import { fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';

export default function CarrierPoliciesPage() {
  const { user } = useAuth();
  const canEdit = hasRole(user, 'OWNER');
  const res = useApi<{ policy: CarrierPolicy }>('/carrier/policies');
  const toast = useToast();
  const [form, setForm] = useState<PolicyForm | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (res.data) setForm(policyToForm(res.data.policy));
  }, [res.data]);

  if (res.loading && !res.data)
    return (
      <div className="max-w-md">
        <Skeleton />
      </div>
    );
  if (res.error || !res.data || !form)
    return (
      <Card>
        <EmptyState
          title="Couldn't load policies"
          action={
            <Button variant="secondary" onClick={res.reload}>
              Try again
            </Button>
          }
        >
          {res.error}
        </EmptyState>
      </Card>
    );
  const policy = res.data.policy;
  const dirty = JSON.stringify(form) !== JSON.stringify(policyToForm(policy));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    setErrors({});
    try {
      const out = await api<{ policy: CarrierPolicy }>('/carrier/policies', {
        method: 'PUT',
        json: {
          bandPct: form.bandPct,
          marginFloorPct: form.marginFloorPct,
          invoiceApprovalAbove: fromRupeeInput(form.invoiceApprovalAbove),
          maxAdvancePct: form.maxAdvancePct,
          advanceApprovalAbove: fromRupeeInput(form.advanceApprovalAbove),
          backupApproverId: form.backupApproverId || null,
          autonomy: form.autonomy,
        },
      });
      res.setData(out);
      toast({ tone: 'success', title: 'Policies saved.', text: 'Logged with your name and time.' });
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <PageHeader
        title="Policies"
        subtitle={
          canEdit
            ? 'Decide what your agents may do alone, and your pricing and approval limits.'
            : 'Only the owner can change these. You can see them here.'
        }
      />
      {formError && <Banner tone="danger">{formError}</Banner>}

      <Card>
        <SettingsSection
          title="What each agent may do"
          description="Suggest only = drafts for you. Ask first = acts after your one-tap approval. Act within limits = acts alone inside the limits below."
        >
          <div>
        {POLICY_AGENTS.map((a) => (
          <div
            key={a.id}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-line-faint py-2.5 first:pt-0 last:border-0 last:pb-0"
          >
            <div>
              <div className="font-semibold">{a.name}</div>
              <div className="text-sm text-ink-muted">{a.desc}</div>
            </div>
            <div
              role="radiogroup"
              aria-label={`${a.name} autonomy`}
              className="inline-flex max-w-full gap-0.5 rounded-btn border border-line bg-hover p-0.5"
            >
              {POLICY_LEVELS.map((label, lvl) => {
                const on = form.autonomy[a.id] === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={!canEdit}
                    onClick={() => setForm({ ...form, autonomy: { ...form.autonomy, [a.id]: lvl } })}
                    className={`min-h-[30px] rounded-md px-2.5 text-xs font-semibold disabled:cursor-not-allowed touch:min-h-[44px] ${on ? 'bg-surface text-brand-dark shadow-card' : 'text-ink-muted enabled:hover:text-ink'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {errors[`autonomy.${a.id}`] && (
              <p role="alert" className="w-full text-xs font-semibold text-tone-danger">
                {errors[`autonomy.${a.id}`]}
              </p>
            )}
          </div>
        ))}
          </div>
        </SettingsSection>
        <SettingsSection title="Pricing and limits" description="Quote band, margin floor and the amounts that need an approval.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <TextField
            label="Rate band around rate card (± %)"
            required
            inputMode="decimal"
            disabled={!canEdit}
            value={form.bandPct}
            onChange={(e) => setForm({ ...form, bandPct: e.target.value.replace(/[^\d.]/g, '') })}
            error={errors.bandPct}
            help="Default band for new rate cards. Quotes inside the band can go out automatically."
          />
          <TextField
            label="Margin floor (%)"
            required
            inputMode="decimal"
            disabled={!canEdit}
            value={form.marginFloorPct}
            onChange={(e) => setForm({ ...form, marginFloorPct: e.target.value.replace(/[^\d.]/g, '') })}
            error={errors.marginFloorPct}
            help="No quote is sent below this margin."
          />
          <TextField
            label="Invoices need approval above (₹)"
            required
            inputMode="numeric"
            disabled={!canEdit}
            value={form.invoiceApprovalAbove}
            onChange={(e) => setForm({ ...form, invoiceApprovalAbove: toRupeeInput(e.target.value) })}
            error={errors.invoiceApprovalAbove}
            help="Smaller invoices go when the shipper's POD rule is met."
          />
          <TextField
            label="Most you can advance a driver (% of agreed amount)"
            required
            inputMode="decimal"
            disabled={!canEdit}
            value={form.maxAdvancePct}
            onChange={(e) => setForm({ ...form, maxAdvancePct: e.target.value.replace(/[^\d.]/g, '') })}
            error={errors.maxAdvancePct}
            help="Between 1 and 100. All advances on one shipment together stay under this share of the amount you agreed."
          />
          <TextField
            label="Driver advances need approval above (₹)"
            required
            inputMode="numeric"
            disabled={!canEdit}
            value={form.advanceApprovalAbove}
            onChange={(e) => setForm({ ...form, advanceApprovalAbove: toRupeeInput(e.target.value) })}
            error={errors.advanceApprovalAbove}
            help="Counted across the shipment, so splitting an advance does not avoid it. The owner's own advances never wait. Use 0 to send every advance for approval."
          />
          <SelectField
            label="Backup approver"
            optional
            disabled={!canEdit}
            value={form.backupApproverId}
            onChange={(e) => setForm({ ...form, backupApproverId: e.target.value })}
            error={errors.backupApproverId}
            help="Gets reminders when an approval waits more than 2 hours."
          >
            <option value="">No backup</option>
            {policy.approvers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} · {u.roles.map(carrierRoleLabel).join(', ')}
              </option>
            ))}
          </SelectField>
        </div>
        </SettingsSection>
      {canEdit && dirty && (
        <SaveBar>
          <Button type="submit" loading={busy}>
            Save changes
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setForm(policyToForm(policy));
              setErrors({});
              setFormError('');
            }}
          >
            Discard
          </Button>
          <span className="text-sm text-ink-muted">You have unsaved changes.</span>
        </SaveBar>
      )}
      </Card>
    </form>
  );
}
