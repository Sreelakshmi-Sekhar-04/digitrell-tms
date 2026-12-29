'use client';

import { Banner } from '@/components/ui/Banner';
import { useEffect, useState, type FormEvent } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { carrierToForm } from '@/utils/master.utils';
import { EMPTY_CARRIER_FORM } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { TextField } from '@/components/ui/Field';
import { LocationField } from '@/components/carrier/road/LocationField';
import { useToast } from '@/components/ui/Toast';
import { DataTable, nowrap, td, useTableView } from '@/components/masters/Table';
import { MasterToolbar, NoMatch } from '@/components/masters/MasterToolbar';
import { CarrierStatusChip } from '@/components/masters/CarrierStatusChip';
import type { Carrier, CarrierForm } from '@/types/master.types';

type TypeFilter = 'all' | 'contract' | 'non-contract';
const TYPE_FILTERS: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'contract', label: 'Contract' },
  { id: 'non-contract', label: 'Non-contract' },
];

/** Carrier master: the carriers this shipper works with, their contacts, and a link to each rate card. */
export function CarriersTab({
  canManage,
  addSignal,
  onOpenRateCard,
}: {
  canManage: boolean;
  addSignal: number;
  onOpenRateCard: (carrierId: string) => void;
}) {
  const list = useApi<{ carriers: Carrier[] }>('/carriers');
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const typeParam = params.get('type');
  const typeFilter: TypeFilter = TYPE_FILTERS.find((f) => f.id === typeParam)?.id ?? 'all';
  const [editing, setEditing] = useState<Carrier | 'new' | null>(null);
  const [form, setForm] = useState<CarrierForm>(EMPTY_CARRIER_FORM);
  const [initial, setInitial] = useState<CarrierForm>(EMPTY_CARRIER_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = (c: Carrier | 'new') => {
    const f = c === 'new' ? EMPTY_CARRIER_FORM : carrierToForm(c);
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

  const everyCarrier = list.data?.carriers ?? [];
  const view = useTableView(
    typeFilter === 'all' ? everyCarrier : everyCarrier.filter((c) => (c.relationship === 'CONTRACT') === (typeFilter === 'contract')),
    {
      search: (c) => [c.name, c.city, c.gstin, c.contactName, c.contactPhone, c.phone].filter(Boolean).join(' '),
      sorts: { name: (c) => c.name, city: (c) => c.city, lanes: (c) => c.approvedLanes },
    },
  );

  const set = <K extends keyof CarrierForm>(k: K, v: CarrierForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const current = editing && editing !== 'new' ? editing : null;
  const identityLocked = !!current && !current.canEditIdentity;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    // Send only what changed when editing, so a locked name or mobile is never sent back.
    const body: Record<string, unknown> =
      editing === 'new'
        ? form
        : Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== initial[k as keyof CarrierForm]));
    try {
      const isNew = editing === 'new';
      const res = await api<{ carrier: Carrier; alreadyOnDigitRell?: boolean; notice?: string }>(
        isNew ? '/carriers' : `/carriers/${current!.id}`,
        { method: isNew ? 'POST' : 'PATCH', json: body },
      );
      toast(
        isNew
          ? {
              tone: 'success',
              title: `${res.carrier.name} added.`,
              text: res.alreadyOnDigitRell
                ? (res.notice ?? 'They were already registered, so their details are kept. Add their rate card and approve them on lanes.')
                : 'Next: add their rate card and approve them on lanes.',
            }
          : { tone: 'success', title: 'Carrier saved.' },
      );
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

  if (list.loading && !list.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  if (list.error)
    return (
      <EmptyState
        title="Couldn't load carriers"
        action={
          <Button variant="secondary" onClick={list.reload}>
            Try again
          </Button>
        }
      >
        {list.error}
      </EmptyState>
    );
  const all = list.data?.carriers ?? [];
  const nContract = all.filter((c) => c.relationship === 'CONTRACT').length;
  const counts: Record<TypeFilter, number> = {
    all: all.length,
    contract: nContract,
    'non-contract': all.length - nContract,
  };
  const rows =
    typeFilter === 'all' ? all : all.filter((c) => (c.relationship === 'CONTRACT') === (typeFilter === 'contract'));
  const setType = (t: TypeFilter) => {
    const p = new URLSearchParams(params.toString());
    if (!p.get('tab')) p.set('tab', 'carriers');
    if (t === 'all') p.delete('type');
    else p.set('type', t);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  return (
    <>
      {all.length > 0 && (
        <MasterToolbar noun="carriers" view={view} total={rows.length}>
          <div role="group" aria-label="Filter by carrier type" className="flex flex-wrap gap-1">
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={typeFilter === f.id}
                onClick={() => setType(f.id)}
                className={`min-h-[30px] rounded-btn border px-2.5 text-xs font-semibold touch:min-h-[44px] ${
                  typeFilter === f.id
                    ? 'border-brand bg-brand-tint text-brand-dark'
                    : 'border-line-strong bg-surface text-ink-soft hover:bg-hover'
                }`}
              >
                {f.label} ({counts[f.id]})
              </button>
            ))}
          </div>
        </MasterToolbar>
      )}
      {all.length > 0 && rows.length === 0 ? (
        <EmptyState title={typeFilter === 'contract' ? 'No contract carriers' : 'No non-contract carriers'}>
          {typeFilter === 'contract'
            ? 'No contract carriers yet. Add a rate card to make a carrier a contract carrier.'
            : 'No non-contract carriers.'}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState
          title="No carriers yet"
          action={canManage ? <Button onClick={() => open('new')}>Add your first carrier</Button> : undefined}
        >
          Add the transport companies you work with. Then give each one a rate card and approve them on your lanes.
        </EmptyState>
      ) : (
        <DataTable
          label="Carriers"
          cards="compact"
          sort={view.sort}
          dir={view.dir}
          onSort={view.onSort}
          headers={[
            { label: 'Carrier', sort: 'name' },
            'Type',
            'Contact',
            { label: 'City', sort: 'city' },
            'GSTIN',
            { label: 'Lanes', sort: 'lanes' },
            'Rate card',
            'Status',
            { label: 'Actions', srOnly: true },
          ]}
        >
          {view.rows.map((c) => (
            <tr key={c.id} className={c.isActive ? '' : 'text-ink-muted'}>
              <td data-slot="title" className={td}>
                <span className="block font-semibold">{c.name}</span>
                <span className="block text-xs text-ink-muted">Owner {prettyPhone(c.phone)}</span>
              </td>
              <td data-slot="fact" data-label="Type" className={td}>
                {c.relationship === 'CONTRACT' ? (
                  <Chip tone="progress">Contract</Chip>
                ) : (
                  <Chip tone="neutral">Non-contract{c.contractEnded ? ' · contract ended' : ''}</Chip>
                )}
              </td>
              <td data-slot="fact" data-label="Contact" className={td}>
                {c.contactName || c.contactPhone ? (
                  <>
                    <span className="block">{c.contactName ?? '—'}</span>
                    {c.contactPhone && (
                      <span className="block text-xs text-ink-muted">{prettyPhone(c.contactPhone)}</span>
                    )}
                  </>
                ) : (
                  <span className="text-ink-muted">—</span>
                )}
              </td>
              <td data-slot="fact" data-label="City" className={td}>{c.city ?? <span className="text-ink-muted">—</span>}</td>
              <td data-slot="fact" data-label="GSTIN" className={`${td} ${nowrap} tabular`}>{c.gstin ?? <span className="text-ink-muted">—</span>}</td>
              <td data-slot="fact" data-label="Lanes" className={`${td} tabular`}>{c.approvedLanes}</td>
              <td data-slot="link" data-label="Rate card" className={td}>
                <button
                  type="button"
                  onClick={() => onOpenRateCard(c.id)}
                  className="inline-flex min-h-[30px] items-center whitespace-nowrap text-left font-semibold text-brand-dark underline-offset-2 hover:underline touch:min-h-[44px]"
                  aria-label={`Rate card for ${c.name}`}
                >
                  {c.rateCard
                    ? `${c.rateCard.rates} rate${c.rateCard.rates === 1 ? '' : 's'}`
                    : canManage
                      ? 'Add rate card'
                      : 'None'}
                </button>
                {c.rateCard?.expiringSoon && c.rateCard.daysToExpiry != null && (
                  <span className="mt-1 block">
                    <Chip tone="action">
                      Ends in {c.rateCard.daysToExpiry} day{c.rateCard.daysToExpiry === 1 ? '' : 's'}
                    </Chip>
                  </span>
                )}
              </td>
              <td data-slot="status" data-label="Status" className={td}>
                <CarrierStatusChip c={c} />
              </td>
              <td data-slot="actions" className={`${td} text-right`}>
                {canManage && (
                  <Button size="sm" variant="ghost" onClick={() => open(c)} aria-label={`Edit ${c.name}`}>
                    Edit
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      {rows.length > 0 && view.rows.length === 0 && <NoMatch noun="carriers" q={view.q} />}

      <Drawer
        open={editing !== null}
        title={editing === 'new' ? 'Add carrier' : 'Edit carrier'}
        subtitle={
          editing === 'new'
            ? 'If the carrier is already registered, it is added to your list as is.'
            : 'Contact details and notes here are yours; other shippers don’t see them.'
        }
        dirty={dirty}
        onClose={() => setEditing(null)}
        onSubmit={save}
        footer={
          <Button type="submit" loading={busy}>
            {editing === 'new' ? 'Save carrier' : 'Save changes'}
          </Button>
        }
      >
        {formError && (
          <Banner tone="danger">{formError}</Banner>
        )}
        <TextField
          label="Carrier company name"
          required
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          error={errors.name}
          disabled={identityLocked}
          placeholder="e.g. Kaveri Roadlines"
        />
        <TextField
          label="Owner's mobile"
          required
          inputMode="tel"
          value={form.phone}
          onChange={(e) => set('phone', e.target.value)}
          error={errors.phone}
          disabled={identityLocked}
          placeholder="98765 43210"
          help={
            identityLocked ? 'Set by the carrier company.' : 'Quote requests and shipment updates go to this number.'
          }
        />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField
            label="Contact person"
            optional
            value={form.contactName}
            onChange={(e) => set('contactName', e.target.value)}
            error={errors.contactName}
            placeholder="Who you deal with"
          />
          <TextField
            label="Contact mobile"
            optional
            inputMode="tel"
            value={form.contactPhone}
            onChange={(e) => set('contactPhone', e.target.value)}
            error={errors.contactPhone}
            placeholder="98765 43210"
          />
          <TextField
            label="Email"
            optional
            type="email"
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
            error={errors.email}
            placeholder="ops@carrier.com"
          />
          <LocationField
            label="City"
            optional
            nameOnly
            value={form.city}
            onChange={(v) => set('city', v)}
            error={errors.city}
            placeholder="e.g. Chennai"
          />
        </div>
        <LocationField
          label="Office address"
          optional
          value={form.address}
          onChange={(v) => set('address', v)}
          onPick={(label) => {
            // "Hosur, Krishnagiri, Tamil Nadu" -> Krishnagiri; "Guntur, Andhra Pradesh" -> Guntur (only when City is empty)
            const parts = label.split(', ');
            if (!form.city.trim()) set('city', parts.length >= 3 ? parts[1]! : parts[0]!);
          }}
          error={errors.address}
        />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField
            label="GSTIN"
            optional
            value={form.gstin}
            onChange={(e) => set('gstin', e.target.value.toUpperCase())}
            error={errors.gstin}
            placeholder="33AABCK1234F1Z5"
            maxLength={15}
            help="Checked against their invoices."
          />
          <TextField
            label="PAN"
            optional
            value={form.pan}
            onChange={(e) => set('pan', e.target.value.toUpperCase())}
            error={errors.pan}
            placeholder="AABCK1234F"
            maxLength={10}
          />
        </div>
        <TextField
          label="Shipments per month"
          optional
          inputMode="numeric"
          value={form.monthlyShipmentLimit}
          onChange={(e) => set('monthlyShipmentLimit', e.target.value.replace(/\D/g, ''))}
          error={errors.monthlyShipmentLimit}
          placeholder="e.g. 40"
          help="The most shipments you will give this carrier in a calendar month, across all routes. Leave empty for no limit. Shown when you book; never shown to the carrier."
        />
        <TextField
          label="Internal note"
          optional
          value={form.internalNote}
          onChange={(e) => set('internalNote', e.target.value)}
          error={errors.internalNote}
          placeholder="Only your team sees this"
          help="Never shown to the carrier."
        />
        <TextField
          label="Notes"
          optional
          value={form.notes}
          onChange={(e) => set('notes', e.target.value)}
          error={errors.notes}
          placeholder="e.g. Good on south lanes; slow with PODs"
        />
        {editing !== 'new' && (
          <div>
            <label className="flex min-h-[36px] touch:min-h-[44px] items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => set('isActive', e.target.checked)}
                className="h-[18px] w-[18px] accent-brand"
              />
              <span>
                <strong>Carrier in use</strong>
                <span className="block text-sm text-ink-muted">
                  Untick to stop approving them on lanes. Past shipments are kept.
                </span>
              </span>
            </label>
            {errors.isActive && (
              <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
                {errors.isActive}
              </p>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
}
