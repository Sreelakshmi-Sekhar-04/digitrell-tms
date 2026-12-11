'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { RISK_OPTIONS } from '@/constants/carrier.lr';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { LrSeries } from '@/types/carrier.types';

/** The carrier's LR series: prefix and next number. Locked once an LR has been issued (numbers are never reused). */
export function LrSeriesCard({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const { user } = useAuth();
  const canSettings = can(user, 'lr.manage');
  const res = useApi<{ lrSeries: LrSeries }>('/carrier/lr-series');
  const [prefix, setPrefix] = useState('');
  const [next, setNext] = useState('1');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [terms, setTerms] = useState('');
  const [branch, setBranch] = useState('');
  const [risk, setRisk] = useState('');
  const [busy, setBusy] = useState(false);
  const series = res.data?.lrSeries ?? null;

  useEffect(() => {
    if (res.data) {
      setPrefix(res.data.lrSeries?.prefix ?? '');
      setNext(String(res.data.lrSeries?.nextNumber ?? 1));
      setTerms(res.data.lrSeries?.terms ?? '');
      setBranch(res.data.lrSeries?.bookingBranch ?? '');
      setRisk(res.data.lrSeries?.defaultRisk ?? '');
    }
  }, [res.data]);

  if (res.loading && !res.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  const locked = !!series?.inUse;
  const settingsDirty =
    !!series && (terms !== (series.terms ?? '') || branch !== (series.bookingBranch ?? '') || risk !== (series.defaultRisk ?? ''));
  const dirty = !series || prefix !== series.prefix || Number(next) !== series.nextNumber || settingsDirty;

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const out = await api<{ lrSeries: LrSeries }>('/carrier/lr-series', {
        method: 'PUT',
        json: {
          prefix,
          // The numbering is locked once an LR is issued; the settings below can still change.
          nextNumber: !locked && next ? Number(next) : undefined,
          terms,
          bookingBranch: branch,
          defaultRisk: risk,
        },
      });
      res.setData(out);
      toast({ tone: 'success', title: 'LR series saved.' });
    } catch (err) {
      setErrors(formErrors(err).fields);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="lr-series" className="mx-4 mb-5 flex flex-col gap-3.5 rounded-xl border border-line p-4 sm:mx-5">
      <h2 className="text-base font-bold">LR series</h2>
      {!series && (
        <p role="status" className="rounded-xl bg-tone-action-bg px-4 py-3 text-sm text-[#6B2E08]">
          Set your LR series before issuing an LR.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField
          label="Prefix"
          value={prefix}
          disabled={!canSettings || locked}
          onChange={(e) => {
            setPrefix(
              e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, '')
                .slice(0, 6),
            );
            setErrors({});
          }}
          error={errors.prefix}
          placeholder="KR"
          help="2 to 6 letters or digits."
        />
        <TextField
          label="Next number"
          inputMode="numeric"
          value={next}
          disabled={!canSettings || locked}
          onChange={(e) => {
            setNext(e.target.value.replace(/\D/g, '').slice(0, 6));
            setErrors({});
          }}
          error={errors.nextNumber}
          help={series ? `Next LR: ${series.preview}` : undefined}
        />
      </div>
      {locked && (
        <p className="text-[13px] text-ink-muted">
          LRs have been issued, so the series is locked. Numbers are never reused.
        </p>
      )}
      <h3 className="mt-1 text-[13px] font-bold uppercase text-ink-muted">Printed on every LR</h3>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField
          label="Default booking branch"
          optional
          value={branch}
          disabled={!canSettings || !series}
          onChange={(e) => setBranch(e.target.value)}
          error={errors.bookingBranch}
        />
        <SelectField
          label="Default risk"
          optional
          value={risk}
          disabled={!canSettings || !series}
          onChange={(e) => setRisk(e.target.value)}
          error={errors.defaultRisk}
        >
          <option value="">Not stated</option>
          {RISK_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
      </div>
      <div>
        <label htmlFor="lr-conditions" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
          Terms and conditions of carriage <span className="font-normal text-ink-muted">(optional)</span>
        </label>
        <textarea
          id="lr-conditions"
          rows={6}
          value={terms}
          disabled={!canSettings || !series}
          onChange={(e) => setTerms(e.target.value)}
          className="w-full rounded-btn border bg-white p-3 text-sm disabled:bg-[#F1F4F3]"
        />
        {errors.terms && <p className="mt-1 text-xs font-semibold text-tone-danger">{errors.terms}</p>}
        <p className="mt-1 text-xs text-ink-muted">
          New LRs start with these. Each LR keeps the text it was issued with.
        </p>
      </div>
      {canSettings ? (
        <div>
          <Button loading={busy} disabled={!dirty || !prefix} onClick={save}>
            Save LR settings
          </Button>
        </div>
      ) : (
        <p className="text-[13px] text-ink-muted">Only the owner or traffic manager can change the LR series.</p>
      )}
    </section>
  );
}
