'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useLrCall } from '@/hooks/useLrCall';
import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { hasRole } from '@/utils/carrier.utils';
import { ERR_BOX } from '@/constants/carrier.constants';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { AssignForm } from '@/components/carrier/execution/AssignForm';
import { NoSeries } from '@/components/carrier/execution/NoSeries';
import {
  LrEntryFields,
  LrWeightConfirm,
  lrEntryBody,
  lrEntryForm,
  lrWeightWarning,
  lrWeights,
} from '@/components/carrier/execution/LrEntryFields';

/** Truck assigned: issue the LR (the carrier numbers it from its own series), or change the truck and driver until then. */
export function AssignedPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const { user } = useAuth();
  const x = load.execution!;
  const [changing, setChanging] = useState(false);
  const [eway, setEway] = useState('');
  const [entry, setEntry] = useState(lrEntryForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, call } = useLrCall(load, onDone);
  const can = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
  const weights = lrWeights(load);
  const warning = lrWeightWarning(entry.chargedWeightKg, weights);
  const [confirming, setConfirming] = useState(false);
  const generate = async () => {
    setConfirming(false);
    setErrors(
      await call(
        'lr',
        { ewayBill: eway || undefined, ...lrEntryBody(entry, !!eway) },
        { title: 'LR issued.', text: 'The shipment is ready for pickup.' },
      ),
    );
  };

  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Truck assigned · issue the LR</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {x.truckNumber} with {x.driverName}
            {x.driverPhone ? ` · ${prettyPhone(x.driverPhone)}` : ''}
            {x.pickupEta ? ` · at pickup ${dateTimeIST(x.pickupEta)}` : ''}. You can change them until the LR is issued.
          </p>
        </div>
        <Chip tone="action">Your task</Chip>
      </div>
      {changing ? (
        <div className="mb-4 rounded-xl border border-line-faint p-4">
          <AssignForm
            load={load}
            changing
            onDone={() => {
              setChanging(false);
              onDone();
            }}
          />
          <Button variant="ghost" className="mt-2" onClick={() => setChanging(false)}>
            Cancel change
          </Button>
        </div>
      ) : (
        <>
          {error === 'NO_LR_SERIES' ? (
            <NoSeries />
          ) : (
            error && (
              <p role="alert" className={ERR_BOX}>
                {error}
              </p>
            )
          )}
          <div className="flex flex-wrap items-start gap-3">
            <div className="w-64">
              <TextField
                label="E-way bill number (optional)"
                inputMode="numeric"
                disabled={!can}
                value={eway}
                onChange={(e) => {
                  setEway(e.target.value.replace(/\D/g, '').slice(0, 14));
                  setErrors({});
                }}
                error={errors.ewayBill}
                help="12 digits. You can add it later by voiding and reissuing."
              />
            </div>
          </div>
          <div className="mt-3">
            <LrEntryFields
              value={entry}
              onChange={(v) => {
                setEntry(v);
                setErrors({});
              }}
              errors={errors}
              disabled={!can}
              hasEway={eway.length > 0}
              weights={weights}
            />
          </div>
          <LrWeightConfirm
            warning={confirming ? warning : null}
            onCancel={() => setConfirming(false)}
            onConfirm={generate}
            confirmLabel="Generate LR anyway"
          />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button loading={busy} disabled={!can} onClick={() => (warning ? setConfirming(true) : generate())}>
              Generate LR
            </Button>
            <Button variant="secondary" onClick={() => setChanging(true)}>
              Change truck or driver
            </Button>
          </div>
          {!can && <p className="mt-2 text-xs text-ink-muted">Only the owner or traffic manager can issue the LR.</p>}
        </>
      )}
    </Card>
  );
}
