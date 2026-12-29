'use client';

import { Banner } from '@/components/ui/Banner';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { CAPACITY_PERIOD_LABELS, CAPACITY_UNIT_LABELS, EMPTY_CAPACITY_FORM } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { ChoiceChips } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';
import { LocationField } from '@/components/carrier/road/LocationField';
import { DataTable, nowrap, td, useTableView } from '@/components/masters/Table';
import { MasterToolbar, NoMatch } from '@/components/masters/MasterToolbar';
import { prettyDate } from '@/utils/format.utils';
import type { Address, CapacityCommitment, CapacityForm, Carrier, Lane } from '@/types/master.types';

const toForm = (c: CapacityCommitment): CapacityForm => ({
  carrierId: c.carrierId,
  origin: c.origin,
  destination: c.destination,
  truckType: c.truckType,
  bodyType: c.bodyType ?? '',
  unit: c.unit,
  period: c.period,
  minQty: String(c.minQty),
  maxQty: String(c.maxQty),
  validFrom: c.validFrom,
  validTo: c.validTo,
  allowExtra: c.allowExtra,
});

interface MonthlyTotal {
  carrierId: string;
  committed: number;
  allocated: number;
  remaining: number;
  openOffers?: number;
  from: string;
  to: string;
}

const unitWord = (unit: string, n: number) =>
  unit === 'SHIPMENTS' ? (n === 1 ? 'shipment' : 'shipments') : n === 1 ? 'truck' : 'trucks';

const periodText = (c: CapacityCommitment) => {
  const { from, to } = c.tracking;
  return from === to ? prettyDate(from) : `${prettyDate(from)} – ${prettyDate(to)}`;
};

function RemainingChip({ c }: { c: CapacityCommitment }) {
  if (c.status === 'EXPIRED') return <Chip tone="neutral">Contract ended</Chip>;
  if (c.status === 'NOT_STARTED') return <Chip tone="neutral">Starts {prettyDate(c.validFrom)}</Chip>;
  if (c.tracking.remaining > 0) return <Chip tone="success">{c.tracking.remaining} left</Chip>;
  return c.allowExtra ? <Chip tone="action">Full, extra allowed</Chip> : <Chip tone="danger">Full</Chip>;
}

/**
 * Master data > Capacity: what each contract carrier has committed per lane and vehicle, and how much of
 * it the period's awarded shipments use. A CONTRACT booking skips a carrier whose commitment is used up.
 */
export function CapacityTab({ canManage, addSignal }: { canManage: boolean; addSignal: number }) {
  const { truckChipsFor, truckLabel, bodyTypes } = useVehicleTypes();
  const [carrierFilter, setCarrierFilter] = useState('');
  const [day, setDay] = useState('');
  const query = new URLSearchParams({
    ...(carrierFilter ? { carrierId: carrierFilter } : {}),
    ...(day ? { date: day } : {}),
  });
  const list = useApi<{ commitments: CapacityCommitment[] }>(`/capacity-commitments?${query}`);
  const carriers = useApi<{ carriers: Carrier[] }>('/carriers');
  const addresses = useApi<{ addresses: Address[] }>('/addresses');
  const lanes = useApi<{ lanes: Lane[] }>('/lanes');
  const totals = useApi<{ totals: MonthlyTotal[] }>('/capacity-commitments/monthly-totals');
  const toast = useToast();
  const [totalFor, setTotalFor] = useState<Carrier | null>(null);
  const [totalValue, setTotalValue] = useState('');
  const [totalError, setTotalError] = useState('');
  const [totalBusy, setTotalBusy] = useState(false);
  const openTotal = (c: Carrier) => {
    setTotalFor(c);
    setTotalValue(c.monthlyShipmentLimit != null ? String(c.monthlyShipmentLimit) : '');
    setTotalError('');
  };
  const saveTotal = async (e: FormEvent) => {
    e.preventDefault();
    if (!totalFor) return;
    setTotalBusy(true);
    setTotalError('');
    try {
      await api(`/carriers/${totalFor.id}`, { method: 'PATCH', json: { monthlyShipmentLimit: totalValue } });
      toast({ tone: 'success', title: 'Shipments per month saved.', text: 'Contract bookings now check the remaining total.' });
      setTotalFor(null);
      totals.reload();
      carriers.reload();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setTotalError(fields.monthlyShipmentLimit || message);
    } finally {
      setTotalBusy(false);
    }
  };
  const usedBy = new Map((totals.data?.totals ?? []).map((t) => [t.carrierId, t]));
  const contractCarriers = (carriers.data?.carriers ?? []).filter(
    (c) => c.isActive && (c.relationship === 'CONTRACT' || c.monthlyShipmentLimit != null),
  );
  const [editing, setEditing] = useState<CapacityCommitment | 'new' | null>(null);
  const [form, setForm] = useState<CapacityForm>(EMPTY_CAPACITY_FORM);
  const [initial, setInitial] = useState<CapacityForm>(EMPTY_CAPACITY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const view = useTableView(list.data?.commitments ?? [], {
    search: (c) => [c.carrierName, `${c.origin} → ${c.destination}`, truckLabel(c.truckType), c.bodyType].filter(Boolean).join(' '),
    sorts: {
      carrier: (c) => c.carrierName,
      lane: (c) => `${c.origin} ${c.destination}`,
      committed: (c) => c.maxQty,
      allocated: (c) => c.tracking.allocated,
      remaining: (c) => c.tracking.remaining,
    },
  });
  const [deleting, setDeleting] = useState(false);

  const open = (c: CapacityCommitment | 'new') => {
    const f = c === 'new' ? { ...EMPTY_CAPACITY_FORM, carrierId: carrierFilter } : toForm(c);
    setForm(f);
    setInitial(f);
    setErrors({});
    setFormError('');
    setEditing(c);
  };

  useEffect(() => {
    if (addSignal > 0 && canManage) open('new');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSignal]);

  const cities = useMemo(() => {
    const s = new Set<string>();
    (addresses.data?.addresses ?? []).forEach((a) => s.add(a.city));
    (lanes.data?.lanes ?? []).forEach((l) => {
      s.add(l.origin);
      s.add(l.destination);
    });
    return [...s].sort();
  }, [addresses.data, lanes.data]);

  const carrierOptions = (carriers.data?.carriers ?? []).filter((c) => c.isActive || c.id === form.carrierId);
  const set = <K extends keyof CapacityForm>(k: K, v: CapacityForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    const body = { ...form, bodyType: form.bodyType || null };
    try {
      const isNew = editing === 'new';
      await api(isNew ? '/capacity-commitments' : `/capacity-commitments/${(editing as CapacityCommitment).id}`, {
        method: isNew ? 'POST' : 'PUT',
        json: body,
      });
      toast({
        tone: 'success',
        title: isNew ? 'Capacity commitment added.' : 'Capacity commitment saved.',
        text: 'Contract bookings on this lane now check the remaining capacity.',
      });
      setEditing(null);
      list.reload();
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
      await api(`/capacity-commitments/${editing.id}`, { method: 'DELETE' });
      toast({ tone: 'success', title: 'Capacity commitment deleted.' });
      setDeleting(false);
      setEditing(null);
      list.reload();
    } catch (err) {
      setDeleting(false);
      setFormError(formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };

  const rows = list.data?.commitments ?? [];

  return (
    <>
      <div className="flex flex-wrap items-start gap-3 border-b border-line-faint px-5 py-3">
        <div className="w-full max-w-[260px]">
          <SelectField label="Carrier" value={carrierFilter} onChange={(e) => setCarrierFilter(e.target.value)}>
            <option value="">All carriers</option>
            {(carriers.data?.carriers ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="w-full max-w-[200px]">
          <TextField
            label="Show the period of"
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            help={day ? undefined : 'Today'}
          />
        </div>
      </div>
      {contractCarriers.length > 0 && (
        <div className="border-b border-line-faint px-5 py-4" data-testid="monthly-totals">
          <h3 className="text-sm font-semibold">Shipments per month</h3>
          <p className="mb-2 text-xs text-ink-muted">
            The most shipments each contract carrier takes from you in a calendar month, across all lanes. Empty means no limit.
          </p>
          <DataTable label="Shipments per month" headers={['Carrier', 'Per month', 'Used this month', 'Left', '']}>
            {contractCarriers.map((c) => {
              const t = usedBy.get(c.id);
              return (
                <tr key={c.id}>
                  <td className={`${td} font-semibold`}>{c.name}</td>
                  <td className={td}>{c.monthlyShipmentLimit ?? <span className="text-ink-muted">No limit</span>}</td>
                  <td className={td}>{t ? t.allocated : c.monthlyShipmentLimit != null ? 0 : ''}</td>
                  <td className={td}>
                    {t && (
                      <>
                        <span className="mr-2">{t.remaining}</span>
                        <Chip tone={t.remaining > 0 ? 'success' : 'danger'}>{t.remaining > 0 ? 'left' : 'Full'}</Chip>
                        {!!t.openOffers && (
                          <span className="block text-xs text-ink-muted">
                            {t.openOffers} {t.openOffers === 1 ? 'offer' : 'offers'} waiting, counted once accepted
                          </span>
                        )}
                      </>
                    )}
                  </td>
                  <td className={`${td} text-right`}>
                    {canManage && (
                      <Button size="sm" variant="ghost" onClick={() => openTotal(c)} aria-label={`Edit shipments per month for ${c.name}`}>
                        Edit
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </div>
      )}
      {list.loading && !list.data ? (
        <div className="p-5">
          <Skeleton />
        </div>
      ) : list.error ? (
        <EmptyState
          title="Couldn't load capacity commitments"
          action={
            <Button variant="secondary" onClick={list.reload}>
              Try again
            </Button>
          }
        >
          {list.error}
        </EmptyState>
      ) : rows.length === 0 && carrierFilter ? (
        // Filtered to one carrier: say so, and leave adding to the page's "+ Add commitment" (it starts with this carrier).
        <EmptyState title="No commitments for this carrier">
          Contract bookings offer this carrier as usual. Use + Add commitment above to limit how many trucks or
          shipments it is offered per day, week or month.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="No capacity commitments yet">
          A commitment is how many trucks or shipments a contract carrier has agreed to supply on a lane and vehicle per
          day, week or month. Contract bookings skip a carrier once its commitment is used up. Carriers without one are
          offered as usual.
        </EmptyState>
      ) : (
        <>
        <MasterToolbar noun="commitments" view={view} total={rows.length} />
        <DataTable
          label="Capacity commitments"
          cards="compact"
          sort={view.sort}
          dir={view.dir}
          onSort={view.onSort}
          headers={[
            { label: 'Carrier', sort: 'carrier' },
            { label: 'Lane', sort: 'lane' },
            'Vehicle',
            'Period',
            { label: 'Committed', sort: 'committed' },
            { label: 'Allocated', sort: 'allocated' },
            { label: 'Remaining', sort: 'remaining' },
            { label: 'Actions', srOnly: true },
          ]}
        >
          {view.rows.map((c) => (
            <tr key={c.id} className={c.status === 'CURRENT' ? '' : 'text-ink-muted'}>
              <td data-slot="title" className={`${td} font-semibold`}>{c.carrierName}</td>
              <td data-slot="main" data-label="Lane" className={td}>
                {c.origin} → {c.destination}
              </td>
              <td data-slot="fact" data-label="Vehicle" className={td}>
                {truckLabel(c.truckType)}
                {c.bodyType && <span className="block text-xs text-ink-muted">{c.bodyType}</span>}
              </td>
              <td data-slot="fact" data-label="Period" className={td}>
                {CAPACITY_PERIOD_LABELS[c.period]}
                <span className="block text-xs text-ink-muted">{periodText(c)}</span>
              </td>
              <td data-slot="fact" data-label="Committed" className={td}>
                {c.minQty === c.maxQty ? c.maxQty : `${c.minQty}–${c.maxQty}`} {unitWord(c.unit, c.maxQty)}
                <span className="block text-xs text-ink-muted">
                  {prettyDate(c.validFrom)} – {prettyDate(c.validTo)}
                </span>
              </td>
              <td data-slot="fact" data-label="Allocated" className={td}>
                {c.tracking.allocated}
                {c.status === 'CURRENT' && c.tracking.allocated < c.minQty && (
                  <span className="block text-xs text-ink-muted">Below the minimum of {c.minQty}</span>
                )}
              </td>
              <td data-slot="fact" data-label="Remaining" className={td}>
                <span className="mr-2">{c.tracking.remaining}</span>
                <RemainingChip c={c} />
              </td>
              <td data-slot="actions" className={`${td} text-right`}>
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => open(c)}
                    aria-label={`Edit ${c.carrierName} ${c.origin} to ${c.destination}`}
                  >
                    Edit
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
        {view.rows.length === 0 && <NoMatch noun="commitments" q={view.q} />}
        </>
      )}

      <Drawer
        open={totalFor !== null}
        title="Shipments per month"
        subtitle={totalFor ? `The most shipments ${totalFor.name} takes from you in a calendar month. Leave empty for no limit.` : undefined}
        dirty={totalFor != null && totalValue !== (totalFor.monthlyShipmentLimit != null ? String(totalFor.monthlyShipmentLimit) : '')}
        onClose={() => setTotalFor(null)}
        onSubmit={saveTotal}
        footer={
          <Button type="submit" loading={totalBusy}>
            Save
          </Button>
        }
      >
        <TextField
          label="Shipments per month"
          optional
          inputMode="numeric"
          value={totalValue}
          onChange={(e) => {
            setTotalValue(e.target.value.replace(/\D/g, '').slice(0, 6));
            setTotalError('');
          }}
          error={totalError}
        />
      </Drawer>

      <Drawer
        open={editing !== null}
        title={editing === 'new' ? 'Add capacity commitment' : 'Edit capacity commitment'}
        subtitle="Allocated counts this carrier's awarded shipments on the lane and vehicle with a pickup date in the period; cancelled ones are left out."
        dirty={dirty}
        onClose={() => setEditing(null)}
        onSubmit={save}
        footer={
          <>
            <Button type="submit" loading={busy}>
              {editing === 'new' ? 'Save commitment' : 'Save changes'}
            </Button>
            {editing !== 'new' && (
              <Button variant="ghost" onClick={() => setDeleting(true)} disabled={busy}>
                Delete
              </Button>
            )}
          </>
        }
      >
        {formError && (
          <Banner tone="danger">{formError}</Banner>
        )}
        <SelectField
          label="Carrier"
          required
          disabled={editing !== 'new'}
          value={form.carrierId}
          onChange={(e) => set('carrierId', e.target.value)}
          error={errors.carrierId}
        >
          <option value="">Choose a carrier</option>
          {carrierOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.rateCard ? '' : ' (no rate card yet)'}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <LocationField
            label="Pickup city"
            required
            nameOnly
            tripCities={cities}
            value={form.origin}
            onChange={(v) => set('origin', v)}
            error={errors.origin}
            placeholder="e.g. Chennai"
          />
          <LocationField
            label="Drop city"
            required
            nameOnly
            tripCities={cities}
            value={form.destination}
            onChange={(v) => set('destination', v)}
            error={errors.destination}
            placeholder="e.g. Bengaluru"
          />
        </div>
        <ChoiceChips
          label="Vehicle type"
          required
          options={truckChipsFor(editing !== 'new' ? form.truckType : null)}
          value={form.truckType}
          onChange={(v) => set('truckType', v)}
          error={errors.truckType}
        />
        <SelectField
          label="Body type"
          optional
          value={form.bodyType}
          onChange={(e) => set('bodyType', e.target.value)}
          error={errors.bodyType}
          help="Leave as any body type unless the commitment is only for one, e.g. Container."
        >
          <option value="">Any body type</option>
          {bodyTypes.map((b) => (
            <option key={b.id} value={b.name}>
              {b.name}
            </option>
          ))}
          {form.bodyType && !bodyTypes.some((b) => b.name === form.bodyType) && (
            <option value={form.bodyType}>{form.bodyType} (old type)</option>
          )}
        </SelectField>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <ChoiceChips
            label="Capacity unit"
            required
            options={Object.entries(CAPACITY_UNIT_LABELS).map(([value, label]) => ({ value, label }))}
            value={form.unit}
            onChange={(v) => set('unit', v)}
            error={errors.unit}
          />
          <ChoiceChips
            label="Period"
            required
            options={Object.entries(CAPACITY_PERIOD_LABELS).map(([value, label]) => ({ value, label }))}
            value={form.period}
            onChange={(v) => set('period', v)}
            error={errors.period}
          />
        </div>
        <div className="grid grid-cols-2 gap-3.5">
          <TextField
            label="Minimum commitment"
            required
            inputMode="numeric"
            value={form.minQty}
            onChange={(e) => set('minQty', e.target.value.replace(/\D/g, '').slice(0, 4))}
            error={errors.minQty}
            help={`${unitWord(form.unit, 2)} per ${form.period === 'DAILY' ? 'day' : form.period === 'MONTHLY' ? 'month' : 'week'}`}
          />
          <TextField
            label="Maximum commitment"
            required
            inputMode="numeric"
            value={form.maxQty}
            onChange={(e) => set('maxQty', e.target.value.replace(/\D/g, '').slice(0, 4))}
            error={errors.maxQty}
            help="Bookings stop going to this carrier when it is reached."
          />
        </div>
        <div className="grid grid-cols-2 gap-3.5">
          <TextField
            label="Contract start"
            required
            type="date"
            value={form.validFrom}
            onChange={(e) => set('validFrom', e.target.value)}
            error={errors.validFrom}
          />
          <TextField
            label="Contract end"
            required
            type="date"
            value={form.validTo}
            onChange={(e) => set('validTo', e.target.value)}
            error={errors.validTo}
          />
        </div>
        <ChoiceChips
          label="Allow additional capacity"
          required
          options={[
            { value: 'NO', label: 'No', hint: 'stop at the maximum' },
            { value: 'YES', label: 'Yes', hint: 'keep offering above it' },
          ]}
          value={form.allowExtra ? 'YES' : 'NO'}
          onChange={(v) => set('allowExtra', v === 'YES')}
          error={errors.allowExtra}
        />
      </Drawer>
      <Dialog
        open={deleting && editing !== null && editing !== 'new'}
        title="Delete this commitment?"
        onClose={() => setDeleting(false)}
        actions={
          <>
            <Button variant="secondary" data-autofocus onClick={() => setDeleting(false)}>
              Keep it
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              Delete commitment
            </Button>
          </>
        }
      >
        {editing !== null && editing !== 'new' && (
          <p className="text-sm">
            {editing.carrierName}&apos;s commitment for {editing.origin} → {editing.destination}. Past shipments are not
            affected.
          </p>
        )}
      </Dialog>
    </>
  );
}
