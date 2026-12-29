'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors, useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { FREIGHT_TERM_OPTIONS, RISK_OPTIONS } from '@/constants/lr.constants';
import { RadioCards, fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';
import { policyToForm } from '@/utils/policy.utils';
import { AUTONOMY_LEVELS, POLICY_AGENTS } from '@/constants/policy.constants';
import type { Policy, PolicyForm } from '@/types/policy.types';

/** One group of settings: what it is on the left, its controls in a card on the right. */
function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-x-6 gap-y-2 border-t border-line pt-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-ink-muted">{description}</p>}
      </div>
      <Card className="p-4">{children}</Card>
    </section>
  );
}

export default function PoliciesPage() {
  const { user } = useAuth();
  const canEdit = user?.role === 'LOGISTICS_HEAD';
  const res = useApi<{ policy: Policy }>('/policies');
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
      const out = await api<{ policy: Policy }>('/policies', {
        method: 'PUT',
        json: {
          paymentApprovalAbove: fromRupeeInput(form.paymentApprovalAbove),
          quoteWindowHours: Number(form.quoteWindowHours),
          podRule: form.podRule,
          freeWaitingHours: Number(form.freeWaitingHours),
          hardCopyPodForPayment: form.hardCopyPodForPayment,
          paymentTermsDays: Number(form.paymentTermsDays),
          freightTerms: form.freightTerms,
          riskType: form.riskType,
          insuranceNote: form.insuranceNote,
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
    <div className="flex max-w-[1040px] flex-col gap-4">
      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        <PageHeader
          title="Policies and approvals"
          subtitle={
            canEdit
              ? 'Decide what agents may do alone. Changes apply to new shipments.'
              : 'Only the logistics head can change these. You can see them here.'
          }
        />
        {formError && <Banner tone="danger">{formError}</Banner>}

        <Section
          title="What each agent may do"
          description={<>
            Suggest only = drafts for you. Ask first = acts after your one-tap approval. Act within limits = acts alone
            below the limits below.
          </>}
        >
          {POLICY_AGENTS.map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-line-faint py-3 last:border-0"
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
                {AUTONOMY_LEVELS.map((label, lvl) => {
                  const on = form.autonomy[a.id] === lvl;
                  const locked = lvl > policy.maxAutonomy[a.id];
                  return (
                    <button
                      key={lvl}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={!canEdit || locked}
                      title={locked ? 'In this release this agent always asks before it acts.' : undefined}
                      onClick={() => setForm({ ...form, autonomy: { ...form.autonomy, [a.id]: lvl } })}
                      className={`min-h-[30px] rounded-md px-2.5 text-xs font-semibold disabled:cursor-not-allowed touch:min-h-[44px] ${on ? 'bg-surface text-brand-dark shadow-card' : 'text-ink-muted enabled:hover:text-ink'} ${locked ? 'opacity-40' : ''}`}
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
          <p className="mt-3 text-sm text-ink-muted">
            Awards are always approved by a person in this release, except on lanes you set to automatic award.
          </p>
        </Section>

        <Section
          title="Limits"
          description="When a payment needs a person, and what counts as proof of delivery."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField
              label="Payments need approval above (₹)"
              required
              inputMode="numeric"
              disabled={!canEdit}
              value={form.paymentApprovalAbove}
              onChange={(e) => setForm({ ...form, paymentApprovalAbove: toRupeeInput(e.target.value) })}
              error={errors.paymentApprovalAbove}
              help="Smaller invoices are paid when the POD is accepted, if Billing may act within limits."
            />
          </div>
          <div className="mt-4">
            <RadioCards
              label="Proof of delivery (POD) rule"
              options={[
                {
                  value: 'DIGITAL',
                  label: 'Digital photo accepted',
                  help: 'Bill as soon as the signed LR photo is accepted.',
                  disabled: !canEdit,
                },
                {
                  value: 'HARD_COPY',
                  label: 'Hard copy required',
                  help: 'Bill only after the original LR reaches you by courier.',
                  disabled: !canEdit,
                },
                {
                  value: 'BOTH',
                  label: 'Both',
                  help: 'Photo to start billing checks; hard copy before payment.',
                  disabled: !canEdit,
                },
              ]}
              value={form.podRule}
              onChange={(v) => setForm({ ...form, podRule: v })}
              error={errors.podRule}
            />
          </div>
        </Section>

        <Section
          title="Rules"
          description={<>
            Shown on shipments and invoices. They don&apos;t block anything yet.
          </>}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField
              label="Free waiting time at plant / consignee (hours)"
              required
              inputMode="numeric"
              disabled={!canEdit}
              value={form.freeWaitingHours}
              onChange={(e) => setForm({ ...form, freeWaitingHours: e.target.value.replace(/[^\d]/g, '').slice(0, 2) })}
              error={errors.freeWaitingHours}
              help="Detention starts after this. A rate card line can set its own."
            />
            <TextField
              label="Payment terms (days)"
              required
              inputMode="numeric"
              disabled={!canEdit}
              value={form.paymentTermsDays}
              onChange={(e) => setForm({ ...form, paymentTermsDays: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
              error={errors.paymentTermsDays}
              help="Days after the invoice that you pay."
            />
          </div>
          <label className="mt-4 flex min-h-[36px] touch:min-h-[44px] items-center gap-3 text-sm">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={form.hardCopyPodForPayment}
              onChange={(e) => setForm({ ...form, hardCopyPodForPayment: e.target.checked })}
              className="h-[18px] w-[18px] accent-brand"
            />
            <span>
              <strong>Hard-copy POD needed for payment</strong>
              <span className="block text-sm text-ink-muted">
                Shipments and invoices show &ldquo;Hard copy required before payment&rdquo; until the original arrives.
                Payment is not blocked.
              </span>
            </span>
          </label>
        </Section>

        <Section
          title="Lorry receipt (LR) defaults"
          description={<>
            Printed on the carrier&apos;s LR. Each booking can change them under &ldquo;Receiver, LR terms and
            notes&rdquo;.
          </>}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectField
              label="Freight terms"
              disabled={!canEdit}
              value={form.freightTerms}
              onChange={(e) => setForm({ ...form, freightTerms: e.target.value })}
              error={errors.freightTerms}
              help="To be billed: the carrier invoices you after delivery."
            >
              {FREIGHT_TERM_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Risk"
              disabled={!canEdit}
              value={form.riskType}
              onChange={(e) => setForm({ ...form, riskType: e.target.value })}
              error={errors.riskType}
              help="Who bears loss or damage in transit."
            >
              {RISK_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="mt-4">
            <TextField
              label="Insurance"
              optional
              maxLength={120}
              disabled={!canEdit}
              value={form.insuranceNote}
              onChange={(e) => setForm({ ...form, insuranceNote: e.target.value })}
              error={errors.insuranceNote}
              placeholder="e.g. Covered by our transit policy no. 1234 with ABC Insurance"
            />
          </div>
        </Section>

        {canEdit && (
          // Stays on screen once something has changed.
          <div
            className={`flex flex-wrap items-center gap-2 rounded-card py-3 ${
              dirty ? 'sticky bottom-[calc(59px+env(safe-area-inset-bottom))] z-20 border border-line bg-surface px-4 shadow-float md:bottom-3' : 'lg:pl-[264px]'
            }`}
          >
            <Button type="submit" loading={busy} disabled={!dirty}>
              Save changes
            </Button>
            <Button
              variant="secondary"
              disabled={!dirty || busy}
              onClick={() => {
                setForm(policyToForm(policy));
                setErrors({});
                setFormError('');
              }}
            >
              Discard
            </Button>
            {dirty && <span className="text-sm text-ink-muted">You have unsaved changes.</span>}
          </div>
        )}
      </form>
    </div>
  );
}
