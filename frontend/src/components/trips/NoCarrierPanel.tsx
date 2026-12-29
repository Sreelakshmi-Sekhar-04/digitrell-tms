import { Banner } from '@/components/ui/Banner';
import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { OfferList } from '@/components/trips/OfferList';
import { BroadcastNow } from '@/components/trips/panels/BroadcastNow';
import type { TripPanelProps } from '@/types/trip.types';

/** Nobody took the shipment: every carrier passed or missed the time (Contract), or no prices came in (Broadcast). */
export function NoCarrierPanel({ trip, onChanged }: TripPanelProps) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (trip.sourcingMode) {
    const contract = trip.sourcingMode === 'CONTRACT';
    return (
      <Card className="border-tone-action-line p-4">
        <h2 className="text-lg font-semibold">{contract ? 'No carrier accepted' : 'No quotes received'}</h2>
        <p className="mt-1.5 text-sm text-ink-muted">
          {contract
            ? 'Every carrier you chose passed or didn’t answer in time. Broadcast to ask every eligible carrier for a price, or cancel the shipment.'
            : 'No carrier sent a price in the quote window. Broadcast again to ask them once more, or cancel the shipment.'}{' '}
          You can also check your{' '}
          <Link href="/masters?tab=rate-cards" className="underline">
            rate cards
          </Link>
          .
        </p>
        <OfferList trip={trip} />
        <BroadcastNow trip={trip} onChanged={onChanged} />
        <p className="mt-3 text-sm text-ink-muted">To cancel, use Cancel shipment above.</p>
      </Card>
    );
  }

  const sendAgain = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/trips/${trip.id}/send-again`, { method: 'POST' });
      toast({ tone: 'success', title: 'Offers sent again.', text: 'Starting from the lowest contract rate.' });
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  return (
    <Card className="border-tone-action-line p-4">
      <h2 className="text-lg font-semibold">No carrier accepted</h2>
      <p className="mt-1.5 text-sm text-ink-muted">
        Every carrier on contract for this lane passed or didn&apos;t answer in time. Send the offers again from the
        lowest rate, or cancel the shipment. You can also check your{' '}
        <Link href="/masters?tab=rate-cards" className="underline">
          rate cards
        </Link>{' '}
        first.
      </p>
      <OfferList trip={trip} />
      {error && (
        <Banner tone="danger" className="mt-3">
          {error}
        </Banner>
      )}
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Button onClick={sendAgain} loading={busy}>
          Send again
        </Button>
        <span className="self-center text-sm text-ink-muted">To cancel, use Cancel shipment above.</span>
      </div>
    </Card>
  );
}
