'use client';

import { Banner } from '@/components/ui/Banner';
import { useState } from 'react';
import { useCall } from '@/hooks/useCall';
import { useCanRun } from '@/hooks/useCanRun';
import { CLAIM_STATUS_LABELS, CLAIM_STATUS_TONES } from '@/constants/carrier.constants';
import { rupees } from '@/utils/format.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';

/** Claims the shipper raised: accept, or dispute with a reason. */
export function ClaimsList({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const canRun = useCanRun();
  const claims = load.execution?.claims ?? [];
  const c = useCall(onDone);
  const [disputing, setDisputing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  if (!claims.length) return null;
  return (
    <div className="mt-4" data-testid="claims">
      <h3 className="mb-2 text-sm font-semibold">Claims from the shipper</h3>
      {c.error && (
        <Banner tone="danger" className="mb-3">
{c.error}
</Banner>
      )}
      <ul className="flex flex-col gap-3">
        {claims.map((cl) => (
          <li key={cl.id} className="rounded-card border border-line-faint p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">
                {cl.number} · {cl.kind === 'DAMAGE' ? 'Damage' : 'Shortage'} · {cl.qty} units · {rupees(cl.amount)}
              </div>
              <Chip tone={CLAIM_STATUS_TONES[cl.status] ?? 'neutral'}>
                {CLAIM_STATUS_LABELS[cl.status] ?? cl.status}
              </Chip>
            </div>
            <p className="mt-1 text-ink-muted">
              {cl.description}
              {cl.carrierNote ? ` · your note: ${cl.carrierNote}` : ''}
            </p>
            {cl.status === 'RAISED' &&
              canRun &&
              (disputing === cl.id ? (
                <div className="mt-2 flex flex-wrap items-end gap-3">
                  <div className="w-full max-w-sm">
                    <TextField
                      label="Why do you dispute it (shown to the shipper)"
                      required
                      value={note}
                      error={c.fields.note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                  <Button
                    variant="danger"
                    loading={c.busy}
                    onClick={() =>
                      c
                        .run(
                          `/carrier/claims/${cl.id}/respond`,
                          { accept: false, note },
                          'Claim disputed. The shipper reviews it.',
                        )
                        .then((ok) => ok && (setDisputing(null), setNote('')))
                    }
                  >
                    Dispute claim
                  </Button>
                  <Button variant="ghost" onClick={() => setDisputing(null)}>
                    Back
                  </Button>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-3">
                  <Button
                    loading={c.busy}
                    onClick={() =>
                      c.run(
                        `/carrier/claims/${cl.id}/respond`,
                        { accept: true },
                        `Claim ${cl.number} accepted. It comes off the invoice.`,
                      )
                    }
                  >
                    Accept {rupees(cl.amount)}
                  </Button>
                  <Button variant="secondary" onClick={() => setDisputing(cl.id)}>
                    Dispute
                  </Button>
                </div>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
