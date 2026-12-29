'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { clearBookingDraft, useBookingDraft } from '@/hooks/useBookingDraft';
import { prettyPhone, rupees } from '@/utils/format.utils';
import { istLocal, nowIstLocal, timeIST } from '@/utils/date.utils';
import { bookingBody, budgetNumber, receiverPhoneError, toTonnes, weightError } from '@/utils/booking.utils';
import { useRouteAvailability } from '@/hooks/useRouteAvailability';
import { suggestedFleetText, suggestTrucks } from '@/utils/booking-trucks.utils';
import { onDay } from '@/utils/availability-text.utils';
import { EMPTY_BOOKING, emptyMaterial } from '@/constants/booking.constants';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { NoFreeDays } from '@/components/bookings/NoFreeDays';
import { BookingFormCard, type BookingNotes } from '@/components/bookings/BookingFormCard';
import { BookingConfirmCard } from '@/components/bookings/BookingConfirmCard';
import { RecentBookings } from '@/components/bookings/RecentBookings';
import { NO_CONTRACT_CARRIERS, NO_TRUCKS, capacityFullMessage, noRateMessage } from '@/components/bookings/OfferOrder';
import { BulkUpload } from '@/components/bulk/BulkUpload';
import { Button, LinkButton } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { BookingSummary } from '@/components/bookings/BookingSummary';
import type { TripDetail } from '@/types/trip.types';
import { LocationDrawer } from '@/components/masters/LocationDrawer';
import type { Address } from '@/types/master.types';
import { UsualPicks } from '@/components/bookings/UsualPicks';
import { nextPickup, pickupWords } from '@/utils/booking-suggest.utils';
import type {
  BookedTrip,
  BookingForm,
  BookingHabitsData,
  BookingPreview,
  ContractSummary,
  LaneInfo,
  RecentBooking,
} from '@/types/booking.types';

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
  const habits = useApi<BookingHabitsData>('/bookings/suggestions');
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const [repeatProblem, setRepeatProblem] = useState('');
  const { form, setForm, restoredMore } = useBookingDraft();
  const [showMore, setShowMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{ message: string; noRate?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [preview, setPreview] = useState<BookingPreview | null>(null);
  const [rawLaneInfo, setLaneInfo] = useState<LaneInfo | null>(null);
  // The lane key the carrier list on screen answers (or failed for). Anything else is old or still loading.
  const [laneFor, setLaneFor] = useState('');
  const [notes, setNotes] = useState<BookingNotes>({});
  const [waiting, setWaiting] = useState(false);
  // The server refused because no carrier is free that day (a re-check at Review): the nearest free days.
  const [serverNoFree, setServerNoFree] = useState<{ message: string; days: string[] } | null>(null);
  // Contracts are read once a shipper chooses Contract: only to name a ticked carrier.
  const wantContracts = useRef(false);
  if (form.sourcingMode === 'CONTRACT') wantContracts.current = true;
  const contracts = useApi<{ contracts: ContractSummary[] }>(wantContracts.current ? '/bookings/contracts' : null);
  // Add or complete a location without leaving the form; a new one is chosen as the pickup or delivery.
  const [locEditing, setLocEditing] = useState<Address | 'new' | null>(null);
  const [locKind, setLocKind] = useState<'PICKUP' | 'DROP'>('DROP');

  useEffect(() => {
    if (restoredMore) setShowMore(true);
  }, [restoredMore]);

  // Once a method, pickup, drop, truck type and date are chosen: the contract carriers with a rate, and how many a broadcast reaches.
  // The budget is sent too so over-budget carriers are flagged; typing it waits a moment before asking again.
  const weightT = form.weight.trim() && !weightError(form) ? toTonnes(form.weight, form.weightUnit) : '';
  const laneKey = [form.pickupAddressId, form.dropAddressId, form.truckType, form.pickupDate, form.bodyType ?? '', weightT, form.reportingAt, form.expectedDeliveryAt].join('|');
  const laneWanted =
    !!form.sourcingMode && !!form.pickupAddressId && !!form.dropAddressId && !!form.truckType && !!form.pickupDate;
  const laneCurrent = laneFor === laneKey;
  const laneInfo = laneWanted && laneCurrent ? rawLaneInfo : null;
  const laneLoading = laneWanted && !laneCurrent;
  useEffect(() => setServerNoFree(null), [laneKey]);
  // The last answer's suggestion stays in the field while the next one loads.
  const suggestedAt = !laneWanted
    ? null
    : ((form.sourcingMode === 'CONTRACT'
        ? rawLaneInfo?.contract.carriers.find((c) => c.id === form.carrierIds[0])?.suggestedDeliveryAt
        : rawLaneInfo?.broadcast.suggestedDeliveryAt) ?? rawLaneInfo?.suggestedDeliveryAt);
  // Too heavy for every truck is said on the weight field; only a date problem shows the free days.
  const nobody = laneInfo?.ready ? laneInfo.unavailable : null;
  const tooHeavy = nobody?.field === 'weightTonnes' ? nobody.message : '';
  const noFree = nobody ? (tooHeavy ? null : { message: nobody.message, days: nobody.freeDays }) : serverNoFree;
  useEffect(() => {
    const { pickupAddressId: p, dropAddressId: d, truckType: t, pickupDate: when } = form;
    if (!laneWanted) {
      setLaneInfo(null);
      setLaneFor('');
      return;
    }
    let live = true;
    const key = laneKey;
    const query = new URLSearchParams({ pickupAddressId: p, dropAddressId: d, truckType: t, pickupDate: when });
    if (form.bodyType) query.set('bodyType', form.bodyType);
    const budget = budgetNumber(form.budget);
    if (budget) query.set('budget', String(budget));
    if (weightT !== '' && weightT > 0) query.set('weightTonnes', String(weightT));
    if (form.reportingAt) query.set('reportingAt', form.reportingAt);
    if (form.expectedDeliveryAt) query.set('expectedDeliveryAt', form.expectedDeliveryAt);
    const timer = window.setTimeout(() => {
      api<LaneInfo>(`/bookings/lane-info?${query}`)
        .then((info) => {
          if (!live) return;
          setLaneInfo(info);
          setLaneFor(key);
        })
        .catch(() => {
          if (!live) return; // a reference only; the review step reports real problems
          setLaneInfo(null);
          setLaneFor(key);
        });
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [laneKey, form.budget, laneWanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickups = useMemo(() => (addresses.data?.addresses ?? []).filter((a) => a.kind !== 'DROP'), [addresses.data]);
  const drops = useMemo(() => (addresses.data?.addresses ?? []).filter((a) => a.kind !== 'PICKUP'), [addresses.data]);
  const byId = (id: string) => addresses.data?.addresses.find((a) => a.id === id);

  // Which trucks can be booked: asked once a method and both places are chosen. No truck type and no carriers are sent,
  // so the answer lists every type for the method and route.
  const mode = form.sourcingMode;
  const routeKey = [mode, form.pickupAddressId, form.dropAddressId].join('|');
  const askRoute = !!mode && !!form.pickupAddressId && !!form.dropAddressId;
  const availability = useRouteAvailability(
    askRoute
      ? {
          mode,
          pickupAddressId: form.pickupAddressId,
          dropAddressId: form.dropAddressId,
          pickupDate: form.pickupDate,
          weightTonnes: weightT === '' ? undefined : String(weightT),
          expectedDeliveryAt: form.expectedDeliveryAt || undefined,
        }
      : null,
  );

  // The route the availability on screen answers. After a change of method or place the old answer stays in the hook
  // for one render; nothing is cleared from it (a truck, a tick) until the answer for the new route has arrived.
  const [availFor, setAvailFor] = useState('');
  useEffect(() => {
    setAvailFor(availability.data ? routeKey : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availability.data]);
  const seenFleet = useRef<{ truck: string; fleet: string; free: number } | null>(null);
  const settled =
    !!availability.data &&
    availFor === routeKey &&
    !availability.loading &&
    !availability.refreshing &&
    !availability.error &&
    availability.data.mode === mode;

  // The chosen truck is kept only while it is still suggested; the shipper is told when it is cleared, or when its
  // free-truck state changed after the date or weight was entered. Never from a loading or old-route answer.
  useEffect(() => {
    if (!settled || !availability.data || !form.truckType) return;
    const s = suggestTrucks(availability.data).find((t) => t.truckType === form.truckType);
    const gone = form.truckType;
    if (!s) {
      seenFleet.current = null;
      setForm((f) => (f.truckType === gone ? { ...f, truckType: '' } : f));
      setNotes((n) => ({
        ...n,
        truck: `${gone} is not available for ${mode === 'CONTRACT' ? 'contract' : 'broadcast'} on this route, so it was cleared. Choose a truck type.`,
        fleet: undefined,
      }));
      return;
    }
    const seen = seenFleet.current;
    if (!seen || seen.truck !== gone) seenFleet.current = { truck: gone, fleet: s.fleet, free: s.freeTrucks };
    else if (seen.fleet !== s.fleet || seen.free !== s.freeTrucks) {
      seenFleet.current = { truck: gone, fleet: s.fleet, free: s.freeTrucks };
      setNotes((n) => ({
        ...n,
        fleet: `${gone} availability changed after you entered the date or weight: ${suggestedFleetText(s, onDay(availability.data!))}. You can still book it.`,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, availability.data, form.truckType]);

  // Ticked carriers are kept only while they are still listed for this route, truck and date. Only a current answer counts,
  // and only once the truck is known to stay: ticks are never checked against a truck the new route is about to clear.
  const truckStays = settled
    ? suggestTrucks(availability.data).some((t) => t.truckType === form.truckType)
    : !!availability.error;
  const listed = new Set(laneInfo?.contract.carriers.map((c) => c.id));
  const dropped =
    form.sourcingMode === 'CONTRACT' && laneInfo?.ready && truckStays ? form.carrierIds.filter((id) => !listed.has(id)) : [];
  const unfree = new Set(laneInfo?.contract.unfree ?? []);
  const away = new Set(laneInfo?.contract.away ?? []);
  const full = new Set((laneInfo?.contract.full ?? []).map((c) => c.id));
  useEffect(() => {
    if (!dropped.length) return;
    const name = (id: string) => contracts.data?.contracts.find((c) => c.carrierId === id)?.carrierName ?? 'A carrier';
    setForm((f) => ({ ...f, carrierIds: f.carrierIds.filter((id) => listed.has(id)) }));
    setNotes((n) => ({
      ...n,
      carriers: `${dropped.map(name).join(', ')} ${dropped.length > 1 ? 'were' : 'was'} unticked: ${dropped.every((id) => full.has(id)) ? 'capacity commitment used up for this period' : dropped.every((id) => unfree.has(id)) ? 'no free truck or driver that day' : dropped.every((id) => unfree.has(id) || away.has(id) || full.has(id)) ? 'no longer available on this date' : `no contract rate for ${form.truckType} on this route and date`}.`,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laneInfo, form.carrierIds, form.sourcingMode, truckStays]);

  const pickTruck = (t: string) => {
    seenFleet.current = null;
    setNotes((n) => ({ ...n, truck: undefined, fleet: undefined }));
    set('truckType', t);
  };

  const clearErrors = (match: (key: string) => boolean) =>
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !match(k))));

  // The delivery location's contact fills the receiver, unless the user typed someone else.
  const receiverOf = (a: Address | undefined) => ({
    receiverName: a?.contactName ?? '',
    receiverPhone: a?.contactPhone ? prettyPhone(a.contactPhone) : '',
  });
  const withReceiver = (f: BookingForm, next: Address | undefined) => {
    const prev = receiverOf(byId(f.dropAddressId));
    const untouched =
      (!f.receiverName && !f.receiverPhone) ||
      (f.receiverName === prev.receiverName && f.receiverPhone === prev.receiverPhone);
    return untouched && next ? { ...f, ...receiverOf(next) } : f;
  };

  const set = <K extends keyof BookingForm>(k: K, v: BookingForm[K]) => {
    // A reporting time on the old pickup date moves with the pickup date.
    setForm((f) => ({
      ...(k === 'dropAddressId' ? withReceiver(f, byId(v as string)) : f),
      [k]: v,
      // A choice made by hand is the shipper's own: no longer "filled for you".
      ...(k === 'reportingAt' ? { autoTime: '' } : {}),
      ...(k === 'carrierIds'
        ? {
            autoCarrierId: '',
            declinedCarrierId: f.autoCarrierId && !(v as string[]).includes(f.autoCarrierId) ? f.autoCarrierId : f.declinedCarrierId,
          }
        : {}),
      ...(k === 'pickupDate' && f.reportingAt && f.reportingAt.slice(0, 10) === f.pickupDate
        ? { reportingAt: `${v}${f.reportingAt.slice(10)}` }
        : {}),
    }));
    setErrors((e) => ({
      ...e,
      [k]: '',
      ...(k === 'pickupDate' ? { reportingAt: '' } : {}),
      ...(k === 'pickupDate' || k === 'reportingAt' ? { expectedDeliveryAt: '' } : {}),
      ...(k === 'weightUnit' ? { weight: '' } : {}),
    }));
    if (k === 'carrierIds') setNotes((n) => ({ ...n, carriers: undefined }));
    setFormError(null);
  };

  const showErrors = (err: unknown) => {
    if (err instanceof ApiError) {
      const f = { ...(err.body.fields ?? {}) };
      if (err.body.code === 'NO_FREE_CARRIER') {
        if (!f.weightTonnes) setServerNoFree({ message: err.body.message, days: (f.freeDays ?? '').split(',').filter(Boolean) });
        delete f.freeDays;
        delete f.pickupDate;
      }
      if (f.receiverContact) f.receiverPhone = f.receiverContact;
      if (f.weightTonnes) f.weight = f.weightTonnes;
      if (['receiverPhone', 'notes', 'deliveryType', 'freightTerms', 'riskType', 'insuranceNote'].some((k) => f[k]))
        setShowMore(true);
      setErrors(f);
      setFormError({ message: err.body.message, noRate: err.body.code === 'NO_CONTRACT_RATE' });
    } else setFormError({ message: 'Something went wrong. Please try again.' });
  };

  // Pressing Review while the trucks or carriers for this route are still loading waits for them: they decide what is valid.
  // Contract with exactly one carrier who can take the load: tick it for the shipper (never one of several).
  const eligible = form.sourcingMode === 'CONTRACT' && laneInfo?.ready && truckStays && !noFree ? laneInfo.contract.carriers : null;
  const only = eligible?.length === 1 ? eligible[0]!.id : null;
  // Not after a carrier the shipper had was cleared (the note says so): the next choice is theirs.
  const tickOnly = !!only && !form.carrierIds.length && !notes.carriers && form.declinedCarrierId !== only;
  const autoStale =
    !!eligible && eligible.length > 1 && !!form.autoCarrierId && form.carrierIds.length === 1 && form.carrierIds[0] === form.autoCarrierId;
  useEffect(() => {
    if (tickOnly) {
      setForm((f) => (f.carrierIds.length ? f : { ...f, carrierIds: [only!], autoCarrierId: only! }));
      setErrors((e) => ({ ...e, carrierIds: '' }));
    } else if (autoStale) {
      setForm((f) => ({ ...f, carrierIds: [], autoCarrierId: '' }));
      setNotes((n) => ({ ...n, carriers: 'More than one carrier can take this load now, so none is chosen for you. Choose who to offer it to.' }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickOnly, autoStale]);

  // A route shipped before brings the reporting time used last on it, only into an empty field (or over one filled this way).
  const lastTime = habits.data?.routes.find((r) => r.pickupAddressId === form.pickupAddressId && r.dropAddressId === form.dropAddressId)?.lastTime;
  useEffect(() => {
    const auto = !!form.autoTime && form.reportingAt.slice(11) === form.autoTime;
    if (!habits.data || (form.reportingAt && !auto)) return;
    const at = lastTime && form.pickupDate ? `${form.pickupDate}T${lastTime}` : '';
    const next = at > nowIstLocal() ? at : '';
    if (next === form.reportingAt) return;
    setForm((f) => ({ ...f, reportingAt: next, autoTime: next ? lastTime! : '' }));
    setErrors((e) => ({ ...e, reportingAt: '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habits.data, form.pickupAddressId, form.dropAddressId, form.pickupDate]);

  // New material rows start with the unit used on the latest shipment; it stays a normal, changeable choice.
  const lastUnit = recent.data?.recent[0]?.materials?.[0]?.packageUnit ?? '';
  const [clears, setClears] = useState(0);
  useEffect(() => {
    if (!lastUnit) return;
    setForm((f) =>
      f.materials.some((m) => !m.packageUnit)
        ? { ...f, materials: f.materials.map((m) => (m.packageUnit ? m : { ...m, packageUnit: lastUnit })) }
        : f,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastUnit, form.materials.length, clears]);

  const lanePending = laneLoading || (!settled && !availability.error) || dropped.length > 0 || tickOnly;
  const reviewRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (waiting && !lanePending) {
      setWaiting(false);
      reviewRef.current();
    }
  }, [waiting, lanePending]);

  const review = async (e?: FormEvent) => {
    e?.preventDefault();
    if (lanePending) {
      setWaiting(true);
      return;
    }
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
    // No carrier is free that day: nothing can be sent; the message and the free days are on the form.
    if (laneInfo?.ready && laneInfo.unavailable) return;
    // A method with nobody for this route stays selectable, but cannot be sent: say what to do instead.
    if (laneInfo?.ready && form.sourcingMode === 'CONTRACT' && !laneInfo.contract.carriers.length) {
      setErrors((x) => ({
        ...x,
        sourcingMode:
          laneInfo.noCapacity && laneInfo.message
            ? laneInfo.message
            : `${NO_CONTRACT_CARRIERS} Use Broadcast or change the route.`,
      }));
      return;
    }
    if (laneInfo?.ready && form.sourcingMode === 'BROADCAST' && !laneInfo.broadcast.count) {
      setErrors((x) => ({ ...x, sourcingMode: `${NO_TRUCKS} Use Contract or change the route.` }));
      return;
    }
    if (form.sourcingMode === 'CONTRACT' && !form.carrierIds.length) {
      setErrors((x) => ({ ...x, carrierIds: 'Choose the carrier to offer the load to.' }));
      return;
    }
    // A ticked contract with no rate for this truck type, route and day is a problem to fix, never dropped for the shipper.
    if (laneInfo?.ready && form.sourcingMode === 'CONTRACT') {
      const rated = new Set(laneInfo.contract.carriers.map((c) => c.id));
      const missing = form.carrierIds.find((id) => !rated.has(id));
      if (missing) {
        const name = contracts.data?.contracts.find((c) => c.carrierId === missing)?.carrierName ?? 'A ticked carrier';
        const full = laneInfo.contract.full?.find((c) => c.id === missing);
        setErrors((x) => ({
          ...x,
          carrierIds: full ? capacityFullMessage(full.name, full.capacity) : noRateMessage(name, form.truckType),
        }));
        return;
      }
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

  reviewRef.current = () => void review();

  const confirm = async () => {
    setBusy(true);
    try {
      const { trip } = await api<{ trip: BookedTrip }>('/bookings', { method: 'POST', json: bookingBody(form) });
      clearBookingDraft(user?.id);
      toast({ tone: 'success', title: `${trip.number} booked.`, text: bookedText(trip) });
      router.push(`/shipments/${trip.id}`);
    } catch (err) {
      setPreview(null);
      showErrors(err);
      setBusy(false);
    }
  };

  const repeat = (r: RecentBooking) => {
    // A new draft from that shipment: route, truck and goods; the next valid day at its usual time (never a past date).
    // The delivery order number, notes and budget belong to each shipment and are not copied.
    const when = nextPickup(r.usualTime ?? habits.data?.usualTime);
    setForm((f) => ({
      ...f,
      pickupAddressId: r.pickupAddressId,
      dropAddressId: r.dropAddressId,
      truckType: r.truckType,
      bodyType: r.bodyType ?? '',
      materials: r.materials?.length
        ? r.materials.map((m) => ({
            ...emptyMaterial(),
            name: m.name,
            packageQty: String(m.packageQty),
            packageUnit: m.packageUnit,
          }))
        : [{ ...emptyMaterial(), name: r.material }],
      oversized: r.oversized ?? false,
      weight: r.weightTonnes != null ? String(r.weightTonnes) : '',
      weightUnit: 't',
      pickupDate: when.date,
      reportingAt: when.reportingAt,
      autoTime: '',
      deliveryOrderNo: '',
      expectedDeliveryAt: '',
      // The method and the ticked contracts are never chosen by a repeat. The truck stays only if it is suggested.
    }));
    setFilledFrom(
      `Filled from ${r.number ?? 'that shipment'}. Pickup suggested for ${pickupWords(when.date, when.time)}; check the date and quantities.`,
    );
    seenFleet.current = null;
    setNotes({});
    setErrors({});
    setFormError(null);
    setPreview(null);
  };

  // "Your usual": a route fills pickup and drop (and the usual truck if none is chosen); goods fill the first material.
  const fillRoute = (r: BookingHabitsData['routes'][number]) => {
    setForm((f) => ({
      ...f,
      pickupAddressId: r.pickupAddressId,
      dropAddressId: r.dropAddressId,
      truckType: f.truckType || (r.truckType ?? ''),
    }));
    setNotes((n) => ({ ...n, truck: undefined, fleet: undefined }));
    setFormError(null);
  };
  const fillGoods = (g: BookingHabitsData['goods'][number]) => {
    setForm((f) => ({
      ...f,
      materials: [
        {
          ...emptyMaterial(),
          name: g.material,
          packageQty: g.packageQty ? String(g.packageQty) : '',
          packageUnit: g.packageUnit ?? '',
        },
        ...f.materials.slice(1),
      ],
      weight: g.weightTonnes != null ? String(g.weightTonnes) : f.weight,
      weightUnit: g.weightTonnes != null ? 't' : f.weightUnit,
    }));
    setFormError(null);
  };

  // The list's and the record's "Repeat this shipment" open this page with ?repeat=<trip id>.
  const repeatOne = async (id: string) => {
    const gone = 'That shipment could not be repeated: it is no longer available or its saved locations were removed. Pick a recent one, or fill in the form.';
    try {
      const list = await api<{ recent: RecentBooking[] }>('/bookings/recent?limit=30');
      let found = list.recent.find((r) => r.id === id);
      if (!found) {
        // Not the newest of its kind: the record itself has what a repeat copies.
        const { trip } = await api<{ trip: TripDetail }>(`/trips/${id}`);
        const { pickup: from, drop: to, truckType } = trip;
        if (from && to && truckType && byId(from.id) && byId(to.id))
          found = {
            id: trip.id,
            number: trip.number,
            pickupAddressId: from.id,
            dropAddressId: to.id,
            lane: `${from.city} → ${to.city}`,
            pickupName: from.name,
            dropName: to.name,
            truckType,
            bodyType: trip.bodyType,
            material: trip.material ?? '',
            materials: trip.materials,
            oversized: trip.oversized,
            weightTonnes: trip.weightTonnes,
            lastBooked: trip.createdAt,
          };
      }
      if (found) repeat(found);
      else setRepeatProblem(gone);
    } catch {
      setRepeatProblem(gone);
    }
  };
  const repeatedById = useRef(false);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('repeat');
    if (!addresses.data || repeatedById.current || !id || id === 'last') return;
    repeatedById.current = true;
    void repeatOne(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addresses.data]);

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

  const locationDrawer = (
    <LocationDrawer
      editing={locEditing}
      defaults={{ kind: locKind }}
      onClose={() => setLocEditing(null)}
      onSaved={(a) => {
        const isNew = locEditing === 'new';
        setLocEditing(null);
        addresses.reload();
        if (!isNew) return;
        if (a.kind !== 'DROP' && (locKind === 'PICKUP' || !form.pickupAddressId)) set('pickupAddressId', a.id);
        if (a.kind !== 'PICKUP' && (locKind === 'DROP' || !form.dropAddressId)) {
          setForm((f) => ({ ...withReceiver(f, a), dropAddressId: a.id }));
          setErrors((e) => ({ ...e, dropAddressId: '' }));
        }
      }}
    />
  );
  const addLocation = (kind: 'PICKUP' | 'DROP') => {
    setLocKind(kind);
    setLocEditing('new');
  };

  if (addresses.loading && !addresses.data) return <Skeleton lines={4} />;

  if (!pickups.length || !drops.length) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Book a shipment" />
        <Card>
          <EmptyState
            title={!pickups.length ? 'Add a pickup location first' : 'Add a delivery location first'}
            action={
              <Button onClick={() => addLocation(!pickups.length ? 'PICKUP' : 'DROP')}>
                {!pickups.length ? '+ New pickup location' : '+ New consignee / delivery location'}
              </Button>
            }
          >
            Shipments pick the pickup and delivery from your saved locations, with the consignor and consignee details
            the LR and e-way bill need. You can also manage them in{' '}
            <Link href="/masters?tab=addresses" className="underline">
              Master data › Locations
            </Link>
            .
          </EmptyState>
        </Card>
        {locationDrawer}
      </div>
    );
  }

  const pickup = byId(form.pickupAddressId);
  const drop = byId(form.dropAddressId);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Book a shipment"
        subtitle={
          preview
            ? 'Check the details. Nothing is sent until you confirm.'
            : 'Choose how to book, then the route. No price to type. Pick a recent shipment to fill the form in one click.'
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
        note="Expected delivery is optional. Leave it blank and we suggest one."
        onImported={() => recent.reload()}
        doneAction={
          <LinkButton href="/shipments" variant="secondary">
            Go to Shipments
          </LinkButton>
        }
      />
      {repeatProblem && <Banner tone="action">{repeatProblem}</Banner>}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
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
            errors={{
              ...errors,
              ...(tooHeavy && !errors.weight ? { weight: tooHeavy } : {}),
              // Nobody is free for as long as the delivery time asks: said on that field too.
              ...(nobody && form.expectedDeliveryAt && nobody.message.includes('your delivery date') ? { expectedDeliveryAt: nobody.message } : {}),
            }}
            suggestedDelivery={suggestedAt ? istLocal(suggestedAt) : ''}
            set={set}
            clearErrors={clearErrors}
            pickups={pickups}
            drops={drops}
            goods={habits.data?.goods ?? []}
            lastUnit={lastUnit}
            onAddLocation={addLocation}
            onEditLocation={(a) => setLocEditing(a)}
            laneInfo={laneInfo}
            laneLoading={laneLoading}
            contracts={contracts.data?.contracts ?? null}
            availability={availability}
            notes={notes}
            onPickTruck={pickTruck}
            waiting={waiting}
            filledNote={!form.sourcingMode && !!(form.pickupAddressId || form.dropAddressId || form.truckType)}
            formError={formError}
            noFree={noFree}
            onPickDay={(d) => {
              setServerNoFree(null);
              set('pickupDate', d);
            }}
            isLogisticsHead={user?.role === 'LOGISTICS_HEAD'}
            showMore={showMore}
            onToggleMore={() => setShowMore((s) => !s)}
            busy={busy}
            onSubmit={review}
            onClear={() => {
              setForm(EMPTY_BOOKING);
              setClears((n) => n + 1);
              setFilledFrom(null);
              setNotes({});
              setWaiting(false);
              seenFleet.current = null;
              setErrors({});
              setFormError(null);
            }}
          />
        )}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-[72px] lg:max-h-[calc(100dvh-88px)] lg:overflow-y-auto">
          {!preview && <BookingSummary form={form} pickup={pickup} drop={drop} />}
          <RecentBookings recent={recent.data?.recent} onRepeat={repeat} filledFrom={filledFrom} />
          <UsualPicks habits={habits.data} onRoute={fillRoute} onGoods={fillGoods} />
        </aside>
      </div>
      {locationDrawer}
    </div>
  );
}
