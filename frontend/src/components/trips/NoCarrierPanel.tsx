import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { OfferList } from '@/components/trips/OfferList';
import type { TripPanelProps } from '@/types/trip.types';

/** Every carrier passed or missed the response time. */
export function NoCarrierPanel({ trip, onChanged }: TripPanelProps) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
    <Card className="border-[#E9C9A0] p-5">
      <h2 className="text-lg font-semibold">No carrier accepted</h2>
      <p className="mt-1.5 text-sm text-ink-muted">
        Every carrier on contract for this lane passed or didn&apos;t answer in time. Send the offers again from the
        lowest rate, or cancel the booking. You can also check your{' '}
        <Link href="/masters?tab=rate-cards" className="underline">
          rate cards
        </Link>{' '}
        first.
      </p>
      <OfferList trip={trip} />
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-tone-danger">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Button onClick={sendAgain} loading={busy}>
          Send again
        </Button>
        <span className="self-center text-[13px] text-ink-muted">To cancel, use Cancel booking above.</span>
      </div>
    </Card>
  );
}
