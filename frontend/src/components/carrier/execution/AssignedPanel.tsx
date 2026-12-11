'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { hasRole } from '@/utils/carrier.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { LrForm } from '@/components/carrier/execution/LrForm';
import { AssignForm } from '@/components/carrier/execution/AssignForm';

/** Truck assigned: issue the LR (the carrier numbers it from its own series), or change the truck and driver until then. */
export function AssignedPanel({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const { user } = useAuth();
  const x = load.execution!;
  const [changing, setChanging] = useState(false);
  const can = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');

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
          <div className="flex flex-wrap items-start gap-3">
            <Button variant="secondary" onClick={() => setChanging(true)}>
              Change truck or driver
            </Button>
          </div>
          {!can && <p className="mt-2 text-xs text-ink-muted">Only the owner or traffic manager can issue the LR.</p>}
          <LrForm load={load} mode="assign" onDone={onDone} />
        </>
      )}
    </Card>
  );
}
