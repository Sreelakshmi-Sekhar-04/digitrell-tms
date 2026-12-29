'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { blankRateLine, rateCardSnapshot, rateCardToForm } from '@/utils/master.utils';
import { ANY_TRUCK } from '@/hooks/useVehicleTypes';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { Dialog } from '@/components/ui/Dialog';
import { ComboField } from '@/components/ui/ComboField';
import { Banner } from '@/components/ui/Banner';
import { useTableView } from '@/components/masters/Table';
import { MasterToolbar, NoMatch } from '@/components/masters/MasterToolbar';
import { TextField } from '@/components/ui/Field';
import { fromRupeeInput } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';
import { RateCardsTable } from '@/components/masters/RateCardsTable';
import { RateLinesEditor } from '@/components/masters/RateLinesEditor';
import type { Address, Carrier, Lane, RateCard, RateCardForm, RateLineForm } from '@/types/master.types';

/**
 * Rate cards: the freight each carrier has agreed with you, per lane and truck type. Shown as a
 * reference when booking and comparing quotes; nothing is awarded from them automatically.
 */
export function RateCardsTab({
  canManage,
  addSignal,
  openCarrierId,
  onOpened,
}: {
  canManage: boolean;
  addSignal: number;
  openCarrierId: string | null;
  onOpened: () => void;
}) {
  const cards = useApi<{ rateCards: RateCard[] }>('/rate-cards');
  const carriers = useApi<{ carriers: Carrier[] }>('/carriers');
  const lanes = useApi<{ lanes: Lane[] }>('/lanes');
  const addresses = useApi<{ addresses: Address[] }>('/addresses');
  const toast = useToast();
  const [editing, setEditing] = useState<RateCard | 'new' | null>(null);
  const [form, setForm] = useState<RateCardForm>({ carrierId: '', validFrom: '', validTo: '', notes: '', lines: [] });
  const [initial, setInitial] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const allCards = cards.data?.rateCards ?? [];
  const withoutCard = (carriers.data?.carriers ?? []).filter(
    (c) => c.isActive && !allCards.some((rc) => rc.carrier.id === c.id),
  );

  const view = useTableView(cards.data?.rateCards ?? [], {
    search: (c) => [c.carrier.name, ...c.lines.map((l) => `${l.origin} → ${l.destination} ${l.truckType}`)].join(' '),
    sorts: { carrier: (c) => c.carrier.name, rates: (c) => c.lines.length, low: (c) => Math.min(...c.lines.map((l) => l.rate ?? 0)) },
  });
  const [deleting, setDeleting] = useState(false);

  const open = (card: RateCard | 'new', carrierId = '') => {
    // A new card starts with one row per lane the carrier is approved on, so only the freight is left to fill in.
    const approvedOn = (lanes.data?.lanes ?? []).filter(
      (l) => l.isActive && l.carriers.some((c) => c.id === carrierId),
    );
    const f: RateCardForm =
      card === 'new'
        ? {
            carrierId,
            validFrom: '',
            validTo: '',
            notes: '',
            lines: approvedOn.length
              ? approvedOn.map((l) =>
                  // A rate is always for one truck type: an "Any truck type" lane leaves it for the user to pick.
                  blankRateLine({
                    origin: l.origin,
                    destination: l.destination,
                    truckType: l.truckType === ANY_TRUCK ? '' : l.truckType,
                  }),
                )
              : [blankRateLine()],
          }
        : rateCardToForm(card);
    setForm(f);
    setInitial(rateCardSnapshot(f));
    setErrors({});
    setFormError('');
    setEditing(card);
  };

  useEffect(() => {
    if (addSignal > 0 && canManage) open('new');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSignal]);

  // Opened from the Carriers tab: show that carrier's card, or start one.
  useEffect(() => {
    if (!openCarrierId || !cards.data || !carriers.data || !lanes.data) return;
    const card = cards.data.rateCards.find((c) => c.carrier.id === openCarrierId);
    if (card) open(card);
    else if (canManage) open('new', openCarrierId);
    onOpened();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCarrierId, cards.data, carriers.data, lanes.data]);

  const cities = useMemo(() => {
    const s = new Set<string>();
    (addresses.data?.addresses ?? []).forEach((a) => s.add(a.city));
    (lanes.data?.lanes ?? []).forEach((l) => {
      s.add(l.origin);
      s.add(l.destination);
    });
    return [...s].sort();
  }, [addresses.data, lanes.data]);

  const setField = <K extends keyof Omit<RateCardForm, 'lines'>>(k: K, v: RateCardForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  const setLine = (i: number, k: keyof Omit<RateLineForm, 'key'>, v: string) => {
    setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
    setErrors((e) => ({ ...e, [`lines.${i}.${k}`]: '', lines: '' }));
  };
  const removeLine = (i: number) => {
    setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }));
    setErrors({}); // indexes shift; errors come back on the next save
  };

  // Choosing the carrier of a new card fills the rows from its lanes, unless rows were already typed in.
  const pickCarrier = (id: string) => {
    const untouched = form.lines.every((l) => !l.origin && !l.destination && !l.truckType && !l.rate);
    if (untouched) open('new', id);
    else setField('carrierId', id);
  };

  const carrierName =
    editing === 'new' ? carriers.data?.carriers.find((c) => c.id === form.carrierId)?.name : editing?.carrier.name;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.carrierId) {
      setErrors({ carrierId: 'Choose the carrier this rate card is for.' });
      return;
    }
    setBusy(true);
    setFormError('');
    const body = {
      validFrom: form.validFrom || null,
      validTo: form.validTo || null,
      notes: form.notes,
      lines: form.lines.map((l) => ({
        origin: l.origin,
        destination: l.destination,
        truckType: l.truckType,
        rate: fromRupeeInput(l.rate),
        detentionPerDay: fromRupeeInput(l.detentionPerDay),
        freeHours: l.freeHours !== '' ? Number(l.freeHours) : null,
        transitDays: l.transitDays ? Number(l.transitDays) : null,
      })),
    };
    try {
      const { rateCard } = await api<{ rateCard: RateCard }>(`/rate-cards/${form.carrierId}`, {
        method: 'PUT',
        json: body,
      });
      toast({
        tone: 'success',
        title: editing === 'new' ? 'Rate card saved.' : 'Rate card updated.',
        text: `${rateCard.carrier.name}: ${rateCard.lines.length} rate${rateCard.lines.length === 1 ? '' : 's'}. Shown when you book on these lanes.`,
      });
      setEditing(null);
      cards.reload();
      carriers.reload();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (editing === 'new' || !editing) return;
    setBusy(true);
    try {
      await api(`/rate-cards/${editing.carrier.id}`, { method: 'DELETE' });
      toast({ tone: 'success', title: 'Rate card deleted.' });
      setDeleting(false);
      setEditing(null);
      cards.reload();
      carriers.reload();
    } catch (err) {
      setDeleting(false);
      setFormError(formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };

  if (cards.loading && !cards.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  if (cards.error)
    return (
      <EmptyState
        title="Couldn't load rate cards"
        action={
          <Button variant="secondary" onClick={cards.reload}>
            Try again
          </Button>
        }
      >
        {cards.error}
      </EmptyState>
    );

  return (
    <>
      {allCards.some((c) => c.expiringSoon) && (
        <div className="px-3 pt-3">
          <Banner tone="action">
          {allCards
            .filter((c) => c.expiringSoon)
            .map((c) => `${c.carrier.name}'s rate card ends in ${c.daysToExpiry} day${c.daysToExpiry === 1 ? '' : 's'}`)
            .join('; ')}
          . Renew before it ends.
          </Banner>
        </div>
      )}
      {allCards.length === 0 ? (
        <EmptyState
          title="No rate cards yet"
          action={
            canManage && withoutCard.length ? <Button onClick={() => open('new')}>Add a rate card</Button> : undefined
          }
        >
          A rate card holds the freight a carrier has agreed with you for each lane and truck type. When you book, the
          shipment is offered to the carrier with the lowest valid rate first, at that rate.
        </EmptyState>
      ) : (
        <>
          <MasterToolbar noun="rate cards" view={view} total={allCards.length} />
          <RateCardsTable view={view} canManage={canManage} onOpen={open} />
          {view.rows.length === 0 && <NoMatch noun="rate cards" q={view.q} />}
        </>
      )}
      {allCards.length > 0 && withoutCard.length > 0 && (
        <p className="border-t border-line-faint px-5 py-3 text-sm text-ink-muted">
          No rate card yet:{' '}
          {withoutCard.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ', '}
              {canManage ? (
                <button
                  type="button"
                  className="inline-flex items-center font-semibold text-brand-dark underline-offset-2 hover:underline touch:min-h-[44px]"
                  onClick={() => open('new', c.id)}
                >
                  {c.name}
                </button>
              ) : (
                c.name
              )}
            </span>
          ))}
        </p>
      )}

      <Drawer
        open={editing !== null}
        title={
          editing === 'new'
            ? 'Add rate card'
            : canManage
              ? `Rate card: ${carrierName ?? ''}`
              : `${carrierName ?? ''} rates`
        }
        subtitle="Freight per shipment agreed with this carrier. Shown as a reference when booking; quotes are never priced from it automatically."
        dirty={canManage && rateCardSnapshot(form) !== initial}
        onClose={() => setEditing(null)}
        onSubmit={canManage ? save : (e) => e.preventDefault()}
        footer={
          canManage ? (
            <>
              <Button type="submit" loading={busy}>
                Save rate card
              </Button>
              {editing !== 'new' && (
                <Button variant="ghost" onClick={() => setDeleting(true)} disabled={busy}>
                  Delete
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        {formError && (
          <Banner tone="danger">{formError}</Banner>
        )}
        <fieldset disabled={!canManage} className="flex flex-col gap-[18px]">
          {editing === 'new' && (
            <ComboField
              label="Carrier"
              required
              placeholder="Choose carrier"
              value={form.carrierId}
              onChange={pickCarrier}
              options={(carriers.data?.carriers ?? [])
                .filter((c) => c.isActive && !allCards.some((rc) => rc.carrier.id === c.id))
                .map((c) => ({ value: c.id, label: c.name }))}
              error={errors.carrierId}
            />
          )}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <TextField
              label="Valid from"
              optional
              type="date"
              value={form.validFrom}
              onChange={(e) => setField('validFrom', e.target.value)}
              error={errors.validFrom}
            />
            <TextField
              label="Valid till"
              optional
              type="date"
              value={form.validTo}
              onChange={(e) => setField('validTo', e.target.value)}
              error={errors.validTo}
              help="Leave empty if open-ended."
            />
          </div>

          <RateLinesEditor
            cities={cities}
            lines={form.lines}
            errors={errors}
            canManage={canManage}
            onChange={setLine}
            onRemove={removeLine}
            onAdd={() => setForm((f) => ({ ...f, lines: [...f.lines, blankRateLine()] }))}
          />
          <TextField
            label="Notes"
            optional
            value={form.notes}
            onChange={(e) => setField('notes', e.target.value)}
            error={errors.notes}
            placeholder="e.g. Rates include loading; toll extra"
          />
        </fieldset>
      </Drawer>
      <Dialog
        open={deleting && editing !== null && editing !== 'new'}
        title="Delete this rate card?"
        onClose={() => setDeleting(false)}
        actions={
          <>
            <Button variant="secondary" data-autofocus onClick={() => setDeleting(false)}>
              Keep it
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              Delete rate card
            </Button>
          </>
        }
      >
        <p className="text-sm">{carrierName}&apos;s rate card. Past shipments are not affected.</p>
      </Dialog>
    </>
  );
}
