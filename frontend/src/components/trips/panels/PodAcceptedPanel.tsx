import { useTripAction } from '@/hooks/useTripAction';
import { POD_RULE_LABEL } from '@/constants/trip.constants';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import type { TripPanelProps } from '@/types/trip.types';

export function PodAcceptedPanel({ trip, onChanged }: TripPanelProps) {
  const { busy, run } = useTripAction(onChanged);
  const needsHard = trip.pod.rule !== 'DIGITAL' && !trip.pod.hardCopy;
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">POD accepted</h2>
      <p className="mt-1.5 text-sm text-ink-muted">
        Your rule: {POD_RULE_LABEL[trip.pod.rule]}.{' '}
        {trip.pod.readyToBill
          ? 'The carrier can invoice now; you will see it here and in Approvals.'
          : 'The carrier can invoice once the original LR reaches you.'}
      </p>
      {needsHard && (
        <Button
          className="mt-3.5"
          variant="secondary"
          loading={busy === 'hard'}
          onClick={() => run('hard', `/trips/${trip.id}/pod/hard-copy`, {}, { title: 'Hard copy marked as received.' })}
        >
          Mark hard copy received
        </Button>
      )}
    </Card>
  );
}
