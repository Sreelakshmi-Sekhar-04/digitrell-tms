'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { blankRateLine, rateCardSnapshot, rateCardToForm } from '@/utils/master.utils';
import { ANY_TRUCK } from '@/hooks/useVehicleTypes';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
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
    if (!window.confirm(`Delete ${editing.carrier.name}'s rate card? Past shipments are not affected.`)) return;
    setBusy(true);
    try {
      await api(`/rate-cards/${editing.carrier.id}`, { method: 'DELETE' });
      toast({ tone: 'success', title: 'Rate card deleted.' });
      setEditing(null);
      cards.reload();
      carriers.reload();
    } catch (err) {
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
        <p role="status" className="border-b border-line-faint bg-tone-action-bg px-5 py-3 text-sm text-[#6B2E08]">
          {allCards
            .filter((c) => c.expiringSoon)
            .map((c) => `${c.carrier.name}'s rate card ends in ${c.daysToExpiry} day${c.daysToExpiry === 1 ? '' : 's'}`)
            .join('; ')}
          . Renew before it ends.
        </p>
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
        <RateCardsTable cards={allCards} canManage={canManage} onOpen={open} />
      )}
      {allCards.length > 0 && withoutCard.length > 0 && (
        <p className="border-t border-line-faint px-5 py-3 text-[13px] text-ink-muted">
          No rate card yet:{' '}
          {withoutCard.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ', '}
              {canManage ? (
                <button
                  type="button"
                  className="font-semibold text-brand underline-offset-2 hover:underline"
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
                <Button variant="ghost" onClick={remove} disabled={busy}>
                  Delete
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        {formError && (
          <p
            role="alert"
            className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]"
          >
            {formError}
          </p>
        )}
        <fieldset disabled={!canManage} className="flex flex-col gap-[18px]">
          {editing === 'new' && (
            <SelectField
              label="Carrier"
              required
              value={form.carrierId}
              onChange={(e) => pickCarrier(e.target.value)}
              error={errors.carrierId}
            >
              <option value="">Choose carrier</option>
              {(carriers.data?.carriers ?? [])
                .filter((c) => c.isActive && !allCards.some((rc) => rc.carrier.id === c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </SelectField>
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
    </>
  );
}
