'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { clearBookingDraft, useBookingDraft } from '@/hooks/useBookingDraft';
import { rupees } from '@/utils/format.utils';
import { timeIST } from '@/utils/date.utils';
import { bookingBody, receiverPhoneError } from '@/utils/booking.utils';
import { EMPTY_BOOKING } from '@/constants/booking.constants';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { BookingFormCard } from '@/components/bookings/BookingFormCard';
import { BookingConfirmCard } from '@/components/bookings/BookingConfirmCard';
import { RecentBookings } from '@/components/bookings/RecentBookings';
import { BulkUpload } from '@/components/bulk/BulkUpload';
import { Button } from '@/components/ui/Button';
import type { Address } from '@/types/master.types';
import type { BookedTrip, BookingForm, BookingPreview, LaneInfo, RecentBooking } from '@/types/booking.types';

export default function NewBookingPage() {
  const router = useRouter();
  const toast = useToast();
  const { user } = useAuth();
  const addresses = useApi<{ addresses: Address[] }>('/addresses');
  const recent = useApi<{ recent: RecentBooking[] }>('/bookings/recent');
  const { form, setForm, restoredMore } = useBookingDraft();
  const [showMore, setShowMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{ message: string; noRate?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [preview, setPreview] = useState<BookingPreview | null>(null);
  const [laneInfo, setLaneInfo] = useState<LaneInfo | null>(null);

  useEffect(() => {
    if (restoredMore) setShowMore(true);
  }, [restoredMore]);

  // Once pickup, drop, truck type and date are chosen: the carriers on contract, in the order they will be offered the load.
  useEffect(() => {
    const { pickupAddressId: p, dropAddressId: d, truckType: t, pickupDate: when } = form;
    if (!p || !d || !t) {
      setLaneInfo(null);
      return;
    }
    let live = true;
    const query = new URLSearchParams({ pickupAddressId: p, dropAddressId: d, truckType: t, pickupDate: when });
    api<LaneInfo>(`/bookings/lane-info?${query}`)
      .then((info) => live && setLaneInfo(info))
      .catch(() => live && setLaneInfo(null)); // a reference only; the review step reports real problems
    return () => {
      live = false;
    };
  }, [form.pickupAddressId, form.dropAddressId, form.truckType, form.pickupDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickups = useMemo(() => (addresses.data?.addresses ?? []).filter((a) => a.kind !== 'DROP'), [addresses.data]);
  const drops = useMemo(() => (addresses.data?.addresses ?? []).filter((a) => a.kind !== 'PICKUP'), [addresses.data]);
  const byId = (id: string) => addresses.data?.addresses.find((a) => a.id === id);

  const set = (k: keyof BookingForm, v: string) => {
    // A reporting time on the old pickup date moves with the pickup date.
    setForm((f) => ({
      ...f,
      [k]: v,
      ...(k === 'pickupDate' && f.reportingAt && f.reportingAt.slice(0, 10) === f.pickupDate
        ? { reportingAt: `${v}${f.reportingAt.slice(10)}` }
        : {}),
    }));
    setErrors((e) => ({ ...e, [k]: '', ...(k === 'pickupDate' ? { reportingAt: '' } : {}) }));
    setFormError(null);
  };

  const showErrors = (err: unknown) => {
    if (err instanceof ApiError) {
      const f = { ...(err.body.fields ?? {}) };
      if (f.receiverContact) f.receiverPhone = f.receiverContact;
      setErrors(f);
      setFormError({ message: err.body.message, noRate: err.body.code === 'NO_CONTRACT_RATE' });
    } else setFormError({ message: 'Something went wrong. Please try again.' });
  };

  const review = async (e: FormEvent) => {
    e.preventDefault();
    const pe = receiverPhoneError(form);
    if (pe) {
      setShowMore(true);
      setErrors((x) => ({ ...x, receiverPhone: pe }));
      return;
    }
    setBusy(true);
    try {
      const p = await api<BookingPreview>('/bookings/preview', { method: 'POST', json: bookingBody(form) });
      setPreview(p);
      window.scrollTo({ top: 0 });
    } catch (err) {
      showErrors(err);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const { trip } = await api<{ trip: BookedTrip }>('/bookings', { method: 'POST', json: bookingBody(form) });
      clearBookingDraft();
      toast({
        tone: 'success',
        title: `${trip.number} booked.`,
        text: `Offered to ${trip.offeredTo.name} at ${rupees(trip.offeredTo.rate)}; it answers by ${timeIST(trip.quoteDeadline)}.`,
      });
      router.push(`/trips/${trip.id}`);
    } catch (err) {
      setPreview(null);
      showErrors(err);
      setBusy(false);
    }
  };

  const repeat = (r: RecentBooking) => {
    setForm((f) => ({
      ...f,
      pickupAddressId: r.pickupAddressId,
      dropAddressId: r.dropAddressId,
      truckType: r.truckType,
      material: r.material,
      weightTonnes: r.weightTonnes != null ? String(r.weightTonnes) : '',
      deliveryOrderNo: r.deliveryOrderNo ?? '',
    }));
    setErrors({});
    setFormError(null);
    setPreview(null);
  };

  // Home's "Repeat last booking" opens this page with ?repeat=last: fill the form from the latest booking once.
  const repeatedFromLink = useRef(false);
  useEffect(() => {
    const latest = recent.data?.recent[0];
    if (repeatedFromLink.current || !latest) return;
    if (new URLSearchParams(window.location.search).get('repeat') === 'last') {
      repeatedFromLink.current = true;
      repeat(latest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recent.data]);

  if (addresses.loading && !addresses.data) return <Skeleton lines={4} />;

  if (!pickups.length || !drops.length) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="New booking" />
        <Card>
          <EmptyState
            title="Save your addresses first"
            action={
              <Link
                href="/masters?tab=addresses"
                className="inline-flex min-h-[44px] items-center rounded-btn bg-brand px-[18px] text-sm font-semibold text-white"
              >
                Add addresses
              </Link>
            }
          >
            Bookings pick the pickup and drop from your saved addresses, so the carrier and driver always get the right
            location and contact.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const pickup = byId(form.pickupAddressId);
  const drop = byId(form.dropAddressId);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="New booking"
        subtitle={
          preview
            ? 'Check the details. Nothing is sent until you confirm.'
            : 'Six fields, no price to type: the load is offered at your contract rates. Pick a recent booking to fill them in one click.'
        }
        actions={
          preview ? undefined : (
            <Button variant="secondary" onClick={() => setBulkOpen(true)}>
              Bulk upload
            </Button>
          )
        }
      />
      <BulkUpload
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        base="/bookings/bulk"
        noun="booking"
        title="Bulk upload bookings"
        columns={['pickup', 'drop', 'pickupDate']}
        onImported={() => recent.reload()}
        doneAction={
          <Link
            href="/trips"
            className="inline-flex min-h-[44px] items-center rounded-btn border border-line-strong bg-white px-[18px] text-sm font-semibold text-ink hover:bg-brand-tint"
          >
            Go to Trips
          </Link>
        }
      />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        {preview && pickup && drop ? (
          <BookingConfirmCard
            form={form}
            preview={preview}
            pickup={pickup}
            drop={drop}
            busy={busy}
            onConfirm={confirm}
            onEdit={() => setPreview(null)}
          />
        ) : (
          <BookingFormCard
            form={form}
            errors={errors}
            set={set}
            pickups={pickups}
            drops={drops}
            laneInfo={laneInfo}
            formError={formError}
            isLogisticsHead={user?.role === 'LOGISTICS_HEAD'}
            showMore={showMore}
            onToggleMore={() => setShowMore((s) => !s)}
            busy={busy}
            onSubmit={review}
            onClear={() => {
              setForm(EMPTY_BOOKING);
              setErrors({});
              setFormError(null);
            }}
          />
        )}
        <aside className="flex flex-col gap-4">
          <RecentBookings recent={recent.data?.recent} onRepeat={repeat} />
        </aside>
      </div>
    </div>
  );
}
