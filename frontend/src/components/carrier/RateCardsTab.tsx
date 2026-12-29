'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useApi } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { prettyDate } from '@/utils/format.utils';
import { EMPTY_RATE_FORM, RATE_STATUS_UI } from '@/constants/carrier.constants';
import type { RateCard, RateCardForm } from '@/types/carrier.types';
import { rateToForm, todayIso, yearEnd } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { LocationField } from '@/components/carrier/road/LocationField';
import { ChoiceChips, fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import { DataTable, nowrap, num, td, useTableView } from '@/components/masters/Table';
import { ListTools, NoMatch } from '@/components/carrier/ListTools';
import { FormError, useDrawerForm } from '@/hooks/useDrawerForm';

export function RateCardsTab({ canManage, addSignal }: { canManage: boolean; addSignal: number }) {
  const { truckChipsFor, truckLabel } = useVehicleTypes();
  const [showInactive, setShowInactive] = useState(false);
  const list = useApi<{ rateCards: RateCard[] }>(`/carrier/rate-cards?includeInactive=${showInactive}`);
  const shippers = useApi<{ shippers: { id: string; name: string }[] }>('/carrier/shippers');
  const d = useDrawerForm<RateCard, RateCardForm>(EMPTY_RATE_FORM, rateToForm);

  useEffect(() => {
    if (addSignal > 0) d.open('new', { validFrom: todayIso(), validTo: yearEnd() });
  }, [addSignal]);

  const table = useTableView(list.data?.rateCards ?? [], {
    search: (r) => `${r.shipper?.name ?? 'Any shipper'} ${r.origin} ${r.destination} ${truckLabel(r.truckType)} ${RATE_STATUS_UI[r.status].label}`,
    sorts: {
      shipper: (r) => r.shipper?.name ?? 'Any shipper',
      lane: (r) => `${r.origin} ${r.destination}`,
      rate: (r) => r.rate,
      margin: (r) => r.marginPct,
      valid: (r) => r.validTo,
    },
  });

  const body = () => ({
    ...d.form,
    shipperId: d.form.shipperId || null,
    rate: fromRupeeInput(d.form.rate),
    tripCost: fromRupeeInput(d.form.tripCost),
  });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const lane = `${d.form.origin} → ${d.form.destination}`;
    const res = d.isNew
      ? await d.send('/carrier/rate-cards', 'POST', body(), `Rate for ${lane} added.`)
      : await d.send(`/carrier/rate-cards/${d.current!.id}`, 'PATCH', body(), 'Rate saved.');
    if (res) list.reload();
  };

  if (list.loading && !list.data)
    return (
      <div className="p-4">
        <Skeleton />
      </div>
    );
  if (list.error)
    return (
      <EmptyState
        title="Couldn't load your price list"
        action={
          <Button variant="secondary" onClick={list.reload}>
            Try again
          </Button>
        }
      >
        {list.error}
      </EmptyState>
    );
  const all = list.data?.rateCards ?? [];
  const rows = table.rows;
  const rate = fromRupeeInput(d.form.rate) ?? 0;
  const band = Number(d.form.bandPct) || 0;
  const cost = fromRupeeInput(d.form.tripCost);
  const margin = rate && cost != null && cost < rate ? Math.round(((rate - cost) / rate) * 1000) / 10 : null;

  return (
    <>
      <ListTools
        label="Search price list"
        placeholder="Search shipper, lane or truck type"
        q={table.q}
        onSearch={table.setQ}
        showInactive={showInactive}
        onShowInactive={setShowInactive}
        count={`${rows.length} rate${rows.length === 1 ? '' : 's'}`}
        note="Your own price list and shipment cost, kept for your reference and margins. Quote requests are priced from the contract rates your shippers set, not from this list."
      />
      {all.length > 0 && rows.length === 0 ? (
        <NoMatch q={table.q} />
      ) : all.length === 0 ? (
        <EmptyState
          title="No price list yet"
          action={
            canManage ? (
              <Button onClick={() => d.open('new', { validFrom: todayIso(), validTo: yearEnd() })}>Add a rate</Button>
            ) : undefined
          }
        >
          Add your own price and shipment cost per lane and truck type. This is a reference for margins, not used for
          quote requests.
        </EmptyState>
      ) : (
        <DataTable
          label="Own price list"
          cards="compact"
          sort={table.sort}
          dir={table.dir}
          onSort={table.onSort}
          headers={[
            { label: 'Shipper', sort: 'shipper' },
            { label: 'Lane', sort: 'lane' },
            'Truck type',
            { label: 'Rate per shipment', sort: 'rate', align: 'right' },
            'Band',
            { label: 'Margin', sort: 'margin', align: 'right' },
            { label: 'Valid', sort: 'valid' },
            'Status',
            { label: 'Edit', srOnly: true },
          ]}
        >
          {rows.map((r) => {
            const ui = RATE_STATUS_UI[r.status];
            return (
              <tr key={r.id} className={r.status === 'ACTIVE' || r.status === 'UPCOMING' ? '' : 'text-ink-muted'}>
                <td data-slot="title" className={td}>{r.shipper?.name ?? 'Any shipper'}</td>
                <td data-slot="main" className={`${td} whitespace-nowrap font-semibold`}>
                  {r.origin} → {r.destination}
                </td>
                <td data-slot="fact" className={`${td} whitespace-nowrap`} data-label="Truck type">{truckLabel(r.truckType)}</td>
                <td data-slot="fact" className={`${td} ${num} font-semibold`} data-label="Rate">{rupees(r.rate)}</td>
                <td data-slot="fact" className={`${td} whitespace-nowrap`} data-label="Band">
                  ±{r.bandPct}%
                  <div className="text-xs text-ink-muted tabular">
                    {rupees(r.bandLow)} – {rupees(r.bandHigh)}
                  </div>
                </td>
                <td data-slot="fact" className={`${td} ${num}`} data-label="Margin">{r.marginPct != null ? `${r.marginPct}%` : '—'}</td>
                <td data-slot="fact" className={`${td} whitespace-nowrap`} data-label="Valid">
                  {prettyDate(r.validFrom)} – {prettyDate(r.validTo)}
                </td>
                <td data-slot="status" className={td}>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                </td>
                <td data-slot="actions" className={`${td} text-right`}>
                  {canManage && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => d.open(r)}
                      aria-label={`Edit rate ${r.origin} to ${r.destination}`}
                    >
                      Edit
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}

      <Drawer
        open={d.editing !== null}
        title={d.isNew ? 'Add rate' : `${d.current?.origin} → ${d.current?.destination}`}
        subtitle="Only the owner can change rates. Every change is logged with your name."
        dirty={d.dirty}
        onClose={d.close}
        onSubmit={save}
        footer={
          <>
            <Button type="submit" loading={d.busy}>
              {d.isNew ? 'Save rate' : 'Save changes'}
            </Button>
            {d.current && (
              <Button
                variant={d.current.isActive ? 'danger' : 'secondary'}
                disabled={d.busy}
                onClick={async () => {
                  if (
                    await d.send(
                      `/carrier/rate-cards/${d.current!.id}`,
                      'PATCH',
                      { isActive: !d.current!.isActive },
                      d.current!.isActive ? 'Rate deactivated.' : 'Rate reactivated.',
                    )
                  )
                    list.reload();
                }}
              >
                {d.current.isActive ? 'Deactivate' : 'Reactivate'}
              </Button>
            )}
          </>
        }
      >
        <FormError message={d.formError} />
        <SelectField
          label="Shipper"
          value={d.form.shipperId}
          onChange={(e) => d.set('shipperId', e.target.value)}
          error={d.errors.shipperId}
          help="A rate for one shipper is used before an “any shipper” rate."
        >
          <option value="">Any shipper</option>
          {(shippers.data?.shippers ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <LocationField
            label="From city"
            required
            nameOnly
            value={d.form.origin}
            onChange={(v) => d.set('origin', v)}
            error={d.errors.origin}
            placeholder="e.g. Chennai"
          />
          <LocationField
            label="To city"
            required
            nameOnly
            value={d.form.destination}
            onChange={(v) => d.set('destination', v)}
            error={d.errors.destination}
            placeholder="e.g. Bengaluru"
          />
        </div>
        <ChoiceChips
          label="Truck type"
          required
          options={truckChipsFor(d.form.truckType)}
          value={d.form.truckType}
          onChange={(v) => d.set('truckType', v)}
          error={d.errors.truckType}
        />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField
            label="Rate per shipment (₹)"
            required
            inputMode="numeric"
            value={d.form.rate}
            onChange={(e) => d.set('rate', toRupeeInput(e.target.value))}
            error={d.errors.rate}
            placeholder="e.g. 42,500"
          />
          <TextField
            label="Band (± %)"
            required
            inputMode="decimal"
            value={d.form.bandPct}
            onChange={(e) => d.set('bandPct', e.target.value.replace(/[^\d.]/g, ''))}
            error={d.errors.bandPct}
            help={
              rate
                ? `Quotes from ${rupees(Math.round(rate * (1 - band / 100)))} to ${rupees(Math.round(rate * (1 + band / 100)))} go without you.`
                : 'Quotes inside the band go without the owner.'
            }
          />
        </div>
        <TextField
          label="Shipment cost (₹)"
          optional
          inputMode="numeric"
          value={d.form.tripCost}
          onChange={(e) => d.set('tripCost', toRupeeInput(e.target.value))}
          error={d.errors.tripCost}
          placeholder="Diesel, tolls, driver"
          help={
            margin != null
              ? `Margin at this rate: ${margin}%. Your margin floor is checked against this cost.`
              : 'Your margin floor is checked against this cost.'
          }
        />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField
            label="Valid from"
            required
            type="date"
            value={d.form.validFrom}
            onChange={(e) => d.set('validFrom', e.target.value)}
            error={d.errors.validFrom}
          />
          <TextField
            label="Valid to"
            required
            type="date"
            value={d.form.validTo}
            onChange={(e) => d.set('validTo', e.target.value)}
            error={d.errors.validTo}
          />
        </div>
      </Drawer>
    </>
  );
}
