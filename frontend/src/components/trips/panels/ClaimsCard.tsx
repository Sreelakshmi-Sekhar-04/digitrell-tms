import { useTripAction } from '@/hooks/useTripAction';
import { rupees } from '@/utils/format.utils';
import { CLAIM_LABEL, CLAIM_TONE } from '@/constants/trip.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import type { TripPanelProps } from '@/types/trip.types';

export function ClaimsCard({ trip, onChanged }: TripPanelProps) {
  const { busy, run } = useTripAction(onChanged);
  if (!trip.claims.length) return null;
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Claims</h2>
      <div className="flex flex-col gap-2.5 text-sm">
        {trip.claims.map((c) => (
          <div
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-line-faint pb-2.5 last:border-0"
          >
            <div>
              <div className="font-semibold">
                {c.number} · {c.qty} × {rupees(c.unitValue)} = {rupees(c.amount)}
              </div>
              <div className="text-[13px] text-ink-muted">
                {c.description}
                {c.carrierNote ? ` · Carrier: “${c.carrierNote}”` : ''}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Chip tone={CLAIM_TONE[c.status]}>{CLAIM_LABEL[c.status]}</Chip>
              {(c.status === 'RAISED' || c.status === 'DISPUTED' || c.status === 'AWAITING_HEAD') &&
                !['INVOICED', 'CLOSED'].includes(trip.status) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy === c.id}
                    onClick={() =>
                      run(
                        c.id,
                        `/trips/${trip.id}/claims/${c.id}/withdraw`,
                        {},
                        { title: `Claim ${c.number} withdrawn.` },
                      )
                    }
                  >
                    Withdraw
                  </Button>
                )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
