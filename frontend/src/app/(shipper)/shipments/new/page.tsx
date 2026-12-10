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
import { bookingBody, budgetNumber, receiverPhoneError, weightError } from '@/utils/booking.utils';
import { EMPTY_BOOKING, emptyMaterial } from '@/constants/booking.constants';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { BookingFormCard } from '@/components/bookings/BookingFormCard';
import { BookingConfirmCard } from '@/components/bookings/BookingConfirmCard';
import { RecentBookings } from '@/components/bookings/RecentBookings';
import { NO_CONTRACT_CARRIERS, NO_TRUCKS } from '@/components/bookings/OfferOrder';
import { BulkUpload } from '@/components/bulk/BulkUpload';
import { Button } from '@/components/ui/Button';
import type { Address } from '@/types/master.types';
import type { BookedTrip, BookingForm, BookingPreview, LaneInfo, RecentBooking } from '@/types/booking.types';

/** One line for the toast after booking: who it went to and by when. */
function bookedText(trip: BookedTrip) {
  const by = timeIST(trip.quoteDeadline);
  if (trip.sourcingMode === 'BROADCAST')
    return `Sent to ${trip.carriersInvited ?? 0} carriers for quotes; the window closes ${by}.`;
  if (Array.isArray(trip.offeredTo))
    return `Offered to ${trip.offeredTo.map((c) => c.name).join(', ')} at the contract rate; they answer by ${by}.`;
  const first = trip.offeredTo;
  return first ? `Offered to ${first.name} at ${rupees(first.rate)}; it answers by ${by}.` : '';
}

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
  const [laneLoading, setLaneLoading] = useState(false);

  useEffect(() => {
    if (restoredMore) setShowMore(true);
  }, [restoredMore]);

  // Once pickup, drop, truck type and date are chosen: the carriers on contract, and how many a broadcast reaches.
  // The budget is sent too so over-budget carriers are flagged; typing it waits a moment before asking again.
  const laneKey = [form.pickupAddressId, form.dropAddressId, form.truckType, form.pickupDate].join('|');
  const lastLane = useRef('');
  const shownLane = useRef('');
  useEffect(() => {
    const { pickupAddressId: p, dropAddressId: d, truckType: t, pickupDate: when } = form;
    if (!p || !d || !t || !when) {
      setLaneInfo(null);
      setLaneLoading(false);
      shownLane.current = '';
      return;
    }
    // A new route: drop the old route's carriers at once, so nothing stale is shown while the new list loads.
    if (shownLane.current !== laneKey) {
      shownLane.current = laneKey;
      setLaneInfo(null);
      setLaneLoading(true);
    }
    let live = true;
    const query = new URLSearchParams({ pickupAddressId: p, dropAddressId: d, truckType: t, pickupDate: when });
    const budget = budgetNumber(form.budget);
    if (budget) query.set('budget', String(budget));
    const timer = window.setTimeout(() => {
      api<LaneInfo>(`/bookings/lane-info?${query}`)
        .then((info) => {
          if (!live) return;
          setLaneInfo(info);
          setLaneLoading(false);
          // Keep the ticks valid for this list. A new lane starts from the suggested carrier; a budget change
          // keeps what the shipper ticked. The chosen method stays: an empty one shows what to do next.
          const fresh = lastLane.current !== laneKey;
          lastLane.current = laneKey;
          const ids = info.contract.carriers.map((c) => c.id);
          setForm((f) => {
            let carrierIds = f.carrierIds.filter((id) => ids.includes(id));
            if (fresh && !carrierIds.length) {
              const top = info.contract.carriers.find((c) => c.recommended);
              carrierIds = top ? [top.id] : [];
            }
            const same =
              carrierIds.length === f.carrierIds.length && carrierIds.every((id, i) => id === f.carrierIds[i]);
            return same ? f : { ...f, carrierIds };
          });
        })
        .catch(() => {
          if (!live) return; // a reference only; the review step reports real problems
          setLaneInfo(null);
          setLaneLoading(false);
        });
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [laneKey, form.budget]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickups = useMemo(() => (addresses.data?.addresses ?? []).filter((a) => a.kind !== 'DROP'), [addresses.data]);
  const drops = useMemo(() => (addresses.data?.addresses ?? []).filter((a) => a.kind !== 'PICKUP'), [addresses.data]);
  const byId = (id: string) => addresses.data?.addresses.find((a) => a.id === id);

  const clearErrors = (match: (key: string) => boolean) =>
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !match(k))));

  const set = <K extends keyof BookingForm>(k: K, v: BookingForm[K]) => {
    // A reporting time on the old pickup date moves with the pickup date.
    setForm((f) => ({
      ...f,
      [k]: v,
      ...(k === 'pickupDate' && f.reportingAt && f.reportingAt.slice(0, 10) === f.pickupDate
        ? { reportingAt: `${v}${f.reportingAt.slice(10)}` }
        : {}),
    }));
    setErrors((e) => ({
      ...e,
      [k]: '',
      ...(k === 'pickupDate' ? { reportingAt: '' } : {}),
      ...(k === 'weightUnit' ? { weight: '' } : {}),
    }));
    setFormError(null);
  };

  const showErrors = (err: unknown) => {
    if (err instanceof ApiError) {
      const f = { ...(err.body.fields ?? {}) };
      if (f.receiverContact) f.receiverPhone = f.receiverContact;
      if (f.weightTonnes) f.weight = f.weightTonnes;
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
    // A typed weight is checked here, so kg and pound values get a message in their own unit.
    // An empty one is left to the server, which reports it with every other missing field.
    const we = form.weight.trim() ? weightError(form) : '';
    if (we) {
      setErrors((x) => ({ ...x, weight: we }));
      return;
    }
    if (!form.sourcingMode) {
      setErrors((x) => ({ ...x, sourcingMode: 'Choose how to find a carrier.' }));
      return;
    }
    // A method with nobody for this route stays selectable, but cannot be sent: say what to do instead.
    if (laneInfo?.ready && form.sourcingMode === 'CONTRACT' && !laneInfo.contract.carriers.length) {
      setErrors((x) => ({ ...x, sourcingMode: `${NO_CONTRACT_CARRIERS} Use Broadcast or change the route.` }));
      return;
    }
    if (laneInfo?.ready && form.sourcingMode === 'BROADCAST' && !laneInfo.broadcast.count) {
      setErrors((x) => ({ ...x, sourcingMode: `${NO_TRUCKS} Use Contract or change the route.` }));
      return;
    }
    if (form.sourcingMode === 'CONTRACT' && !form.carrierIds.length) {
      setErrors((x) => ({ ...x, carrierIds: 'Tick at least one carrier to offer the load to.' }));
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
      toast({ tone: 'success', title: `${trip.number} booked.`, text: bookedText(trip) });
      router.push(`/shipments/${trip.id}`);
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
      bodyType: r.bodyType ?? '',
      // Names carry over; quantity and unit are asked again for every booking.
      materials: (r.materials?.length ? r.materials.map((m) => m.name) : [r.material]).map((name) => ({
        ...emptyMaterial(),
        name,
      })),
      oversized: r.oversized ?? false,
      weight: r.weightTonnes != null ? String(r.weightTonnes) : '',
      weightUnit: 't',
      deliveryOrderNo: r.deliveryOrderNo ?? '',
    }));
    setErrors({});
    setFormError(null);
    setPreview(null);
  };

  // Home's "Repeat last shipment" opens this page with ?repeat=last: fill the form from the latest shipment once.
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
        <PageHeader title="Book a shipment" />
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
            Shipments pick the pickup and drop from your saved addresses, so the carrier and driver always get the right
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
        title="Book a shipment"
        subtitle={
          preview
            ? 'Check the details. Nothing is sent until you confirm.'
            : 'No price to type: offer it to contract carriers or broadcast for quotes. Pick a recent shipment to fill the form in one click.'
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
        noun="shipment"
        title="Bulk upload shipments"
        columns={['pickup', 'drop', 'pickupDate']}
        onImported={() => recent.reload()}
        doneAction={
          <Link
            href="/shipments"
            className="inline-flex min-h-[44px] items-center rounded-btn border border-line-strong bg-white px-[18px] text-sm font-semibold text-ink hover:bg-brand-tint"
          >
            Go to Shipments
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
            clearErrors={clearErrors}
            pickups={pickups}
            drops={drops}
            laneInfo={laneInfo}
            laneLoading={laneLoading}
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
