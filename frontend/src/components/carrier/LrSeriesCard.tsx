'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { SettingsSection } from '@/components/carrier/SettingsSection';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { LrSeries } from '@/types/carrier.types';

/** The carrier's LR series: prefix and next number. Locked once an LR has been issued (numbers are never reused). */
export function LrSeriesCard({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const res = useApi<{ lrSeries: LrSeries }>('/carrier/lr-series');
  const [prefix, setPrefix] = useState('');
  const [next, setNext] = useState('1');
  const [terms, setTerms] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const series = res.data?.lrSeries ?? null;

  useEffect(() => {
    if (res.data) {
      setPrefix(res.data.lrSeries?.prefix ?? '');
      setNext(String(res.data.lrSeries?.nextNumber ?? 1));
      setTerms(res.data.lrSeries?.terms ?? res.data.lrSeries?.defaultTerms ?? '');
    }
  }, [res.data]);

  if (res.loading && !res.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  const locked = !!series?.inUse;
  const savedTerms = series?.terms ?? series?.defaultTerms ?? '';
  const termsDirty = terms.trim() !== savedTerms.trim();
  const dirty = !series || prefix !== series.prefix || Number(next) !== series.nextNumber || termsDirty;

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const out = await api<{ lrSeries: LrSeries }>('/carrier/lr-series', {
        method: 'PUT',
        // The standard text is saved as empty, so later changes to it reach this carrier too.
        json: {
          prefix,
          nextNumber: next ? Number(next) : undefined,
          terms: series && terms.trim() === series.defaultTerms.trim() ? '' : terms,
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
    <div id="lr-series" className="scroll-mt-20 border-t border-line">
    <SettingsSection title="LR series" description="Your lorry receipt numbering and the terms printed on every LR.">
      {!series && <Banner tone="action">Set your LR series before issuing an LR.</Banner>}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField
          label="Prefix"
          value={prefix}
          disabled={!canManage || locked}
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
          disabled={!canManage || locked}
          onChange={(e) => {
            setNext(e.target.value.replace(/\D/g, '').slice(0, 6));
            setErrors({});
          }}
          error={errors.nextNumber}
          help={series ? `Next LR: ${series.preview}` : undefined}
        />
      </div>
      {locked && (
        <p className="text-sm text-ink-muted">
          LRs have been issued, so the series is locked. Numbers are never reused.
        </p>
      )}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold text-ink-soft">
          Terms of carriage <span className="font-normal text-ink-muted">(printed on every LR, one per line)</span>
        </span>
        <textarea
          value={terms}
          rows={4}
          maxLength={1200}
          disabled={!canManage}
          onChange={(e) => {
            setTerms(e.target.value);
            setErrors({});
          }}
          aria-invalid={errors.terms ? true : undefined}
          className={`rounded-btn border bg-surface px-3 py-2 text-sm disabled:bg-hover disabled:text-ink-muted ${errors.terms ? 'border-tone-danger' : 'border-line-strong'}`}
        />
        {errors.terms && <span className="text-xs text-tone-danger">{errors.terms}</span>}
        {series && canManage && terms.trim() !== series.defaultTerms.trim() && (
          <button
            type="button"
            className="self-start text-sm font-semibold text-brand underline"
            onClick={() => setTerms(series.defaultTerms)}
          >
            Use the standard terms
          </button>
        )}
      </label>
      {canManage ? (
        <div>
          <Button loading={busy} disabled={!dirty || !prefix} onClick={save}>
            Save LR series
          </Button>
        </div>
      ) : (
        <p className="text-sm text-ink-muted">Only the owner can change the LR series.</p>
      )}
    </SettingsSection>
    </div>
  );
}
