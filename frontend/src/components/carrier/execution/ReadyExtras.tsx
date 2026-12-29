'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useLrCall } from '@/hooks/useLrCall';
import { rupees } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { hasRole } from '@/utils/carrier.utils';
import { openCarrierLr } from '@/utils/document.utils';
import { ERR_BOX } from '@/constants/carrier.constants';
import type { EwbList, LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { LrEwayBlock, ewbOverrideBody, noOverride, type EwbOverrideState } from '@/components/carrier/execution/LrEwayBlock';
import { NoSeries } from '@/components/carrier/execution/NoSeries';
import {
  LrEntryFields,
  LrWeightConfirm,
  lrEntryBody,
  lrEntryForm,
  lrWeightWarning,
  lrWeights,
} from '@/components/carrier/execution/LrEntryFields';

/** Ready for pickup: the LR number, view/print, and void and reissue (with a reason) until the truck leaves. */
export function ReadyExtras({ load, ewb, onDone }: { load: LoadDetail; ewb: EwbList | null; onDone?: () => void }) {
  const { user } = useAuth();
  const x = load.execution!;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState<EwbOverrideState>(noOverride);
  const [entry, setEntry] = useState(lrEntryForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, call } = useLrCall(load, () => onDone?.());
  const [confirming, setConfirming] = useState(false);
  if (!x.lr) return null;
  const can = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER') && load.panel === 'ready';
  const weights = lrWeights(load);
  const warning = lrWeightWarning(entry.chargedWeightKg, weights);
  const reissue = async () => {
    setConfirming(false);
    const f = await call(
      'lr/reissue',
      { reason, ...lrEntryBody(entry), ...ewbOverrideBody(override) },
      { title: 'New LR issued.', text: `${x.lr!.number} is void and will not be used again.` },
    );
    setErrors(f);
    if (!Object.keys(f).length) {
      setOpen(false);
      setReason('');
      setOverride(noOverride);
    }
  };
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">LR {x.lr.number}</h2>
          <p className="text-sm text-ink-muted">
            Issued {dateTimeIST(x.lr.issuedAt)} · e-way bill {x.lr.ewayBills?.length ? x.lr.ewayBills.map((e) => e.number).join(', ') : 'to follow'} · freight{' '}
            {x.awardedAmount != null ? rupees(x.awardedAmount) : '—'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => openCarrierLr(load.id)}>
            View / print LR
          </Button>
          {can && !open && (
            <Button
              variant="ghost"
              onClick={() => {
                // Start from what the current LR carries; the new one keeps it unless changed here.
                setEntry(lrEntryForm(x.lr));
                setOpen(true);
              }}
            >
              Void and reissue
            </Button>
          )}
        </div>
      </div>
      {open && (
        <div className="mt-3 rounded-xl border border-line-faint p-4">
          {error === 'NO_LR_SERIES' ? (
            <NoSeries />
          ) : (
            error && (
              <p role="alert" className={ERR_BOX}>
                {error}
              </p>
            )
          )}
          <div className="grid grid-cols-1 gap-3">
            <TextField
              label="Reason for voiding"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={errors.reason}
            />
          </div>
          <div className="mt-3">
            <LrEwayBlock
              ewb={ewb}
              truckNumber={x.truckNumber}
              isOwner={hasRole(user, 'OWNER')}
              errors={errors}
              override={override}
              onOverride={(o) => {
                setOverride(o);
                setErrors({});
              }}
            />
          </div>
          <div className="mt-3">
            <LrEntryFields
              value={entry}
              onChange={setEntry}
              errors={errors}
              weights={weights}
            />
            <LrWeightConfirm
              warning={confirming ? warning : null}
              onCancel={() => setConfirming(false)}
              onConfirm={reissue}
              confirmLabel="Void and issue anyway"
            />
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            {x.lr.number} is voided and never reused; a new number is issued.
          </p>
          <div className="mt-3 flex gap-2.5">
            <Button loading={busy} onClick={() => (warning ? setConfirming(true) : reissue())}>
              Void and issue new LR
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setErrors({});
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
