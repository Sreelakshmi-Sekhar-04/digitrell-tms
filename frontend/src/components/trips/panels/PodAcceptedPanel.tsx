import { useTripAction } from '@/hooks/useTripAction';
import { POD_RULE_LABEL } from '@/constants/trip.constants';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useApi } from '@/hooks/useApi';
import { dateTimeIST } from '@/utils/date.utils';
import { PodHistory, PodPages } from '@/components/trips/panels/PodPages';
import type { TripPanelProps, TripPod } from '@/types/trip.types';

export function PodAcceptedPanel({ trip, onChanged }: TripPanelProps) {
  const { busy, run } = useTripAction(onChanged);
  const pods = useApi<{ pods: TripPod[] }>(`/trips/${trip.id}/pods`);
  const approved = (pods.data?.pods ?? []).find((p) => p.status === 'APPROVED');
  const earlier = (pods.data?.pods ?? []).filter((p) => p !== approved);
  const needsHard = trip.pod.rule !== 'DIGITAL' && !trip.pod.hardCopy;
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">POD approved</h2>
      <p className="mt-1.5 text-sm text-ink-muted">
        Your rule: {POD_RULE_LABEL[trip.pod.rule]}.{' '}
        {trip.pod.readyToBill
          ? 'The carrier can invoice now; you will see it here and in Approvals.'
          : 'The carrier can invoice once the original LR reaches you.'}
      </p>
      {approved && (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-xs text-ink-muted">
            Approved{approved.verifiedBy ? ` by ${approved.verifiedBy}` : ''}
            {approved.verifiedAt ? ` on ${dateTimeIST(approved.verifiedAt)}` : ''}.
          </p>
          <PodPages pod={approved} />
        </div>
      )}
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
      <PodHistory pods={earlier} />
    </Card>
  );
}
