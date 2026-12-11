'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ApiError, api } from '@/lib/api';
import { useApi, formErrors } from '@/hooks/useApi';
import { useAuth } from '@/lib/auth';
import { hasRole } from '@/utils/carrier.utils';
import { useToast } from '@/components/ui/Toast';
import { LR_STATE_UI } from '@/constants/carrier.lr';
import { ERR_BOX } from '@/constants/carrier.constants';
import type { LoadDetail, LrDraftResponse } from '@/types/carrier.types';
import { draftToForm, formToPayload, goodsSummary, type LrForm as Form } from '@/utils/carrier.lr';
import { openProtectedFile } from '@/utils/driver.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Skeleton } from '@/components/ui/Card';
import { NoSeries } from '@/components/carrier/execution/NoSeries';
import { LrHistory } from '@/components/carrier/execution/LrHistory';
import {
  FreightSection,
  GoodsSection,
  HeaderSection,
  PartiesSection,
  RouteSection,
  SignaturesSection,
  TermsSection,
  TruckSection,
  type SectionProps,
} from '@/components/carrier/execution/LrSections';

function Section({ n, title, summary, children }: { n: number; title: string; summary?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-xl border border-line-faint" data-testid={`lr-section-${n}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2 text-left"
      >
        <span className="text-sm font-bold">
          {n}. {title}
        </span>
        <span className="flex items-center gap-2 text-xs text-ink-muted">
          {summary}
          <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </span>
      </button>
      {open && <div className="border-t border-line-faint p-4">{children}</div>}
    </section>
  );
}

/**
 * The structured LR in 8 collapsible sections. Save draft keeps the working copy; Preview opens a DRAFT-marked PDF;
 * Generate LR issues the number (refused with a list of what is missing); after issue the PDF and the history show.
 * `mode` "assign" is the Truck assigned step (issue here); "ready" edits the copy for a reissue.
 */
export function LrForm({ load, mode, onDone }: { load: LoadDetail; mode: 'assign' | 'ready'; onDone: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const canManage = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
  const res = useApi<LrDraftResponse>(`/carrier/loads/${load.id}/lr/draft`);
  const [f, setF] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [missing, setMissing] = useState<string[]>([]);
  const [busy, setBusy] = useState<'' | 'save' | 'preview' | 'issue'>('');
  const [copy, setCopy] = useState('');
  const [dirty, setDirty] = useState(false);
  const x = load.execution!;
  const issued = !!x.lr;

  useEffect(() => {
    if (res.data && !dirty) {
      setF(draftToForm(res.data.draft));
      setMissing(res.data.missing);
    }
  }, [res.data, dirty]);

  if (res.loading && !res.data) return <Skeleton lines={3} />;
  if (res.error || !res.data || !f)
    return <p className="text-sm text-ink-muted">The LR details could not be loaded. {res.error}</p>;
  const { prefill: pre } = res.data;
  const locked = !res.data.editable || !canManage;
  const set: SectionProps['set'] = (k, v) => {
    setF((cur) => (cur ? { ...cur, [k]: v } : cur));
    setDirty(true);
  };
  const props: SectionProps = { f, set, pre, errors, locked };

  const save = async (quiet = false) => {
    setBusy('save');
    setError('');
    setErrors({});
    try {
      const out = await api<LrDraftResponse>(`/carrier/loads/${load.id}/lr/draft`, {
        method: 'PUT',
        json: formToPayload(f),
      });
      res.setData(out);
      setMissing(out.missing);
      setDirty(false);
      setF(draftToForm(out.draft));
      if (!quiet) toast({ tone: 'success', title: 'LR draft saved.' });
      return true;
    } catch (err) {
      const e = formErrors(err);
      setErrors(e.fields);
      setError(e.message);
      return false;
    } finally {
      setBusy('');
    }
  };

  const preview = async () => {
    if (dirty && !(await save(true))) return;
    setBusy('preview');
    try {
      await openProtectedFile(`/carrier/loads/${load.id}/lr/preview`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The preview could not be opened.');
    } finally {
      setBusy('');
    }
  };

  const issue = async () => {
    if (dirty && !(await save(true))) return;
    setBusy('issue');
    setError('');
    try {
      await api(`/carrier/loads/${load.id}/lr`, { method: 'POST', json: { ewayBill: f.ewayBill || undefined } });
      toast({ tone: 'success', title: 'LR issued.', text: 'The shipment is ready for pickup.' });
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'LR_INCOMPLETE') {
        setMissing(err.body.missing ?? []);
        setError('The LR cannot be issued yet. Fill in what is missing below.');
      } else if (err instanceof ApiError && err.body.code === 'NO_LR_SERIES') setError('NO_LR_SERIES');
      else setError(formErrors(err).message);
    } finally {
      setBusy('');
    }
  };

  const pdf = () =>
    openProtectedFile(`/carrier/loads/${load.id}/lr/pdf${copy ? `?copy=${copy}` : ''}`).catch(() =>
      setError('The PDF could not be opened. Please try again.'),
    );

  const state = res.data.state ? LR_STATE_UI[res.data.state] : null;
  return (
    <div className="mt-4" data-testid="lr-form">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">
          LR details {res.data.lrNumber ? `· ${res.data.lrNumber}` : ''}
        </h3>
        {state && <Chip tone={state.tone}>{state.label}</Chip>}
      </div>
      {error === 'NO_LR_SERIES' ? (
        <NoSeries />
      ) : (
        error && (
          <p role="alert" className={ERR_BOX}>
            {error}
          </p>
        )
      )}
      {missing.length > 0 && !issued && (
        <div
          role="status"
          className="mb-3 rounded-xl border border-[#F2D3A8] bg-tone-action-bg p-3 text-sm text-[#6B2E08]"
          data-testid="lr-missing"
        >
          <strong>Still needed before the LR can be issued:</strong>
          <ul className="mt-1 list-disc pl-5">
            {missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Section n={1} title="Header" summary={pre.carrier.name}>
          <HeaderSection {...props} />
        </Section>
        <Section n={2} title="Consignor and consignee" summary={`${pre.consignor.name} → ${pre.consignee.name}`}>
          <PartiesSection pre={pre} />
        </Section>
        <Section n={3} title="Route" summary={pre.route.lane}>
          <RouteSection {...props} />
        </Section>
        <Section n={4} title="Truck, driver and e-way bill" summary={pre.vehicle.number}>
          <TruckSection {...props} />
        </Section>
        <Section n={5} title="Goods" summary={goodsSummary(f)}>
          <GoodsSection {...props} />
        </Section>
        <Section n={6} title="Freight and payment" summary={f.freightType.replace(/_/g, ' ').toLowerCase()}>
          <FreightSection {...props} />
        </Section>
        <Section n={7} title="Terms">
          <TermsSection {...props} />
        </Section>
        <Section n={8} title="Signatures and POD">
          <SignaturesSection {...props} />
        </Section>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        {!locked && (
          <Button variant="secondary" loading={busy === 'save'} onClick={() => save()}>
            Save draft
          </Button>
        )}
        <Button variant="secondary" loading={busy === 'preview'} onClick={preview}>
          Preview
        </Button>
        {canManage && mode === 'assign' && !issued && (
          <Button loading={busy === 'issue'} onClick={issue}>
            Generate LR
          </Button>
        )}
        {issued && (
          <>
            <select
              aria-label="Copy to download"
              value={copy}
              onChange={(e) => setCopy(e.target.value)}
              className="min-h-[40px] rounded-btn border bg-white px-2 text-sm"
            >
              <option value="">All copies</option>
              {f.copyLabels.map((c) => (
                <option key={c} value={c}>
                  {c.charAt(0) + c.slice(1).toLowerCase()} copy
                </option>
              ))}
            </select>
            <Button variant="secondary" onClick={pdf}>
              Download PDF
            </Button>
          </>
        )}
      </div>
      {dirty && <p className="mt-1 text-xs text-ink-muted">You have unsaved changes.</p>}
      <LrHistory loadId={load.id} refreshKey={x.lr?.number ?? ''} />
    </div>
  );
}
