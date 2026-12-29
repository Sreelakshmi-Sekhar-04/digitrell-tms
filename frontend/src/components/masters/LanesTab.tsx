'use client';

import { Banner } from '@/components/ui/Banner';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { laneToForm } from '@/utils/master.utils';
import { EMPTY_LANE_FORM } from '@/constants/master.constants';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { TextField } from '@/components/ui/Field';
import { LocationField } from '@/components/carrier/road/LocationField';
import { ChoiceChips } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';
import { DataTable, nowrap, td, useTableView } from '@/components/masters/Table';
import { MasterToolbar, NoMatch } from '@/components/masters/MasterToolbar';
import { LaneStatusChip } from '@/components/masters/LaneStatusChip';
import type { Address, Carrier, Lane, LaneForm } from '@/types/master.types';

export function LanesTab({ canManage, addSignal }: { canManage: boolean; addSignal: number }) {
  const { laneTruckChipsFor, truckLabel } = useVehicleTypes();
  const lanes = useApi<{ lanes: Lane[] }>('/lanes');
  const carriers = useApi<{ carriers: Carrier[] }>('/carriers');
  const addresses = useApi<{ addresses: Address[] }>('/addresses');
  const toast = useToast();
  const [editing, setEditing] = useState<Lane | 'new' | null>(null);
  const [form, setForm] = useState<LaneForm>(EMPTY_LANE_FORM);
  const [initial, setInitial] = useState<LaneForm>(EMPTY_LANE_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [newCarrier, setNewCarrier] = useState<{
    open: boolean;
    name: string;
    phone: string;
    errors: Record<string, string>;
    busy: boolean;
  }>({ open: false, name: '', phone: '', errors: {}, busy: false });

  const view = useTableView(lanes.data?.lanes ?? [], {
    search: (l) => [`${l.origin} → ${l.destination}`, truckLabel(l.truckType), ...l.carriers.map((c) => c.name)].join(' '),
    sorts: { lane: (l) => `${l.origin} ${l.destination}`, truck: (l) => truckLabel(l.truckType), carriers: (l) => l.carriers.length },
  });

  const open = (lane: Lane | 'new') => {
    const f = lane === 'new' ? EMPTY_LANE_FORM : laneToForm(lane);
    setForm(f);
    setInitial(f);
    setErrors({});
    setFormError('');
    setNewCarrier({ open: false, name: '', phone: '', errors: {}, busy: false });
    setEditing(lane);
  };

  useEffect(() => {
    if (addSignal > 0 && canManage) open('new');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSignal]);

  const cities = useMemo(
    () => [...new Set((addresses.data?.addresses ?? []).map((a) => a.city))].sort(),
    [addresses.data],
  );
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = <K extends keyof LaneForm>(k: K, v: LaneForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    const body = { ...form, distanceKm: form.distanceKm ? Number(form.distanceKm) : null };
    try {
      const isNew = editing === 'new';
      const { lane } = await api<{ lane: Lane }>(isNew ? '/lanes' : `/lanes/${(editing as Lane).id}`, {
        method: isNew ? 'POST' : 'PATCH',
        json: body,
      });
      toast({
        tone: 'success',
        title: isNew ? 'Lane added.' : 'Lane saved.',
        text: lane.carriers.length
          ? `Quote requests will go to ${lane.carriers.length} carrier${lane.carriers.length > 1 ? 's' : ''}.`
          : 'Approve carriers before booking on it.',
      });
      setEditing(null);
      lanes.reload();
      carriers.reload();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };

  const addCarrier = async () => {
    setNewCarrier((n) => ({ ...n, busy: true, errors: {} }));
    try {
      const { carrier, notice } = await api<{ carrier: Carrier; notice?: string }>('/carriers', {
        method: 'POST',
        json: { name: newCarrier.name, phone: newCarrier.phone },
      });
      await carriers.reload();
      set('carrierIds', [...form.carrierIds, carrier.id]);
      setNewCarrier({ open: false, name: '', phone: '', errors: {}, busy: false });
      toast({
        tone: 'success',
        title: `${carrier.name} added and approved for this lane.`,
        text: notice ?? 'It is in your carrier list too; add its rate card there.',
      });
    } catch (err) {
      setNewCarrier((n) => ({ ...n, busy: false, errors: formErrors(err).fields }));
    }
  };

  if (lanes.loading && !lanes.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  if (lanes.error)
    return (
      <EmptyState
        title="Couldn't load lanes"
        action={
          <Button variant="secondary" onClick={lanes.reload}>
            Try again
          </Button>
        }
      >
        {lanes.error}
      </EmptyState>
    );
  const rows = lanes.data?.lanes ?? [];

  return (
    <>
      {rows.length === 0 ? (
        <EmptyState
          title="No lanes yet"
          action={canManage ? <Button onClick={() => open('new')}>Add your first lane</Button> : undefined}
        >
          A lane is a pickup city, drop city and truck type, with the carriers you trust on it. Offers are priced from
          the Rate cards, not from this list.
        </EmptyState>
      ) : (
        <>
        <MasterToolbar noun="lanes" view={view} total={rows.length} />
        <DataTable
          label="Lanes"
          cards="compact"
          sort={view.sort}
          dir={view.dir}
          onSort={view.onSort}
          headers={[
            { label: 'Lane', sort: 'lane' },
            { label: 'Truck type', sort: 'truck' },
            { label: 'Approved carriers', sort: 'carriers' },
            'Status',
            { label: 'Actions', srOnly: true },
          ]}
        >
          {view.rows.map((l) => (
            <tr key={l.id} className={l.isActive ? '' : 'text-ink-muted'}>
              <td data-slot="title" className={`${td} font-semibold`}>
                {l.origin} → {l.destination}
              </td>
              <td data-slot="fact" data-label="Truck type" className={td}>{truckLabel(l.truckType)}</td>
              <td data-slot="fact" data-label="Approved carriers" className={td}>
                {l.carriers.length ? (
                  l.carriers.map((c) => c.name).join(', ')
                ) : (
                  <span className="text-ink-muted">None yet</span>
                )}
              </td>
              <td data-slot="status" data-label="Status" className={td}>
                <LaneStatusChip l={l} />
              </td>
              <td data-slot="actions" className={`${td} text-right`}>
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => open(l)}
                    aria-label={`Edit ${l.origin} to ${l.destination}`}
                  >
                    Edit
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
        {view.rows.length === 0 && <NoMatch noun="lanes" q={view.q} />}
        </>
      )}

      <Drawer
        open={editing !== null}
        title={editing === 'new' ? 'Add lane' : 'Edit lane'}
        subtitle="Quote requests for this lane go only to the carriers you approve here."
        dirty={dirty}
        onClose={() => setEditing(null)}
        onSubmit={save}
        footer={
          <Button type="submit" loading={busy}>
            {editing === 'new' ? 'Save lane' : 'Save changes'}
          </Button>
        }
      >
        {formError && (
          <Banner tone="danger">{formError}</Banner>
        )}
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
          label="Truck type"
          required
          options={laneTruckChipsFor(form.truckType)}
          value={form.truckType}
          onChange={(v) => set('truckType', v)}
          error={errors.truckType}
        />
        <div className="max-w-[200px]">
          <TextField
            label="Distance (km)"
            optional
            inputMode="numeric"
            value={form.distanceKm}
            onChange={(e) => set('distanceKm', e.target.value.replace(/\D/g, '').slice(0, 4))}
            error={errors.distanceKm}
            help="Printed on the LR."
          />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-ink-soft">Approved carriers</legend>
          <div className="flex flex-col gap-1.5">
            {/* Carriers in use from your carrier list, plus any already on this lane. */}
            {(carriers.data?.carriers ?? [])
              .filter((c) => c.isActive || form.carrierIds.includes(c.id))
              .map((c) => {
                const on = form.carrierIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex min-h-[36px] touch:min-h-[44px] cursor-pointer items-center gap-3 rounded-btn border px-3 text-sm ${on ? 'border-brand bg-brand-soft' : 'border-line'}`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        set('carrierIds', on ? form.carrierIds.filter((x) => x !== c.id) : [...form.carrierIds, c.id])
                      }
                      className="h-[18px] w-[18px] accent-brand"
                    />
                    <span className="flex-1 font-medium">{c.name}</span>
                    {!c.isActive && <Chip tone="neutral">Not in use</Chip>}
                    {c.status === 'INVITED' && (
                      <Chip tone="neutral">{c.joinState === 'AWAITING_APPROVAL' ? 'Waiting for approval' : 'Invited'}</Chip>
                    )}
                  </label>
                );
              })}
          </div>
          {errors.carrierIds && (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
              {errors.carrierIds}
            </p>
          )}
          {newCarrier.open ? (
            <div className="mt-3 flex flex-col gap-3 rounded-card bg-brand-soft p-3.5">
              <TextField
                label="Carrier company name"
                required
                value={newCarrier.name}
                onChange={(e) => setNewCarrier((n) => ({ ...n, name: e.target.value }))}
                error={newCarrier.errors.name}
              />
              <TextField
                label="Owner's mobile"
                required
                inputMode="tel"
                value={newCarrier.phone}
                onChange={(e) => setNewCarrier((n) => ({ ...n, phone: e.target.value }))}
                error={newCarrier.errors.phone}
                help="So the carrier can be reached about this lane."
                placeholder="98765 43210"
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={addCarrier} loading={newCarrier.busy}>
                  Add carrier
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setNewCarrier({ open: false, name: '', phone: '', errors: {}, busy: false })}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="mt-2"
              onClick={() => setNewCarrier((n) => ({ ...n, open: true }))}
            >
              + Add a new carrier
            </Button>
          )}
        </fieldset>
        {editing !== 'new' && (
          <label className="flex min-h-[36px] touch:min-h-[44px] items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => set('isActive', e.target.checked)}
              className="h-[18px] w-[18px] accent-brand"
            />
            <span>
              <strong>Lane in use</strong>
              <span className="block text-sm text-ink-muted">
                Untick to stop booking on this lane. Past shipments are kept.
              </span>
            </span>
          </label>
        )}
      </Drawer>
    </>
  );
}
