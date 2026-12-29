'use client';

import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';
import Link from 'next/link';
import { hasRole, licenceCovers } from '@/utils/carrier.utils';
import { TRUCK_STATUS_UI } from '@/constants/carrier.constants';
import type { AssignDriver, AssignTruck, LoadDetail } from '@/types/carrier.types';
import { TruckDrawer } from '@/components/carrier/TruckDrawer';
import { DriverDrawer } from '@/components/carrier/DriverDrawer';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { ComboField } from '@/components/ui/ComboField';
import { Banner } from '@/components/ui/Banner';
import { PhoneLink } from '@/components/carrier/PhoneLink';

/** Won / Truck assigned: pick truck and driver. Compliance blocks need an owner override with a reason. */
export function AssignForm({ load, onDone, changing }: { load: LoadDetail; onDone: () => void; changing?: boolean }) {
  const { user } = useAuth();
  const toast = useToast();
  const x = load.execution!;
  const first = x.assignment!;
  // Truck and driver choices: refreshed one list at a time after a quick-add, without reloading the shipment.
  const [trucks, setTrucks] = useState<AssignTruck[]>(first.trucks);
  const [drivers, setDrivers] = useState<AssignDriver[]>(first.drivers);
  const opts = { ...first, trucks, drivers };
  // Only the traffic manager may add trucks and drivers (same rule as the fleet page and the API).
  const canCreate = hasRole(user, 'TRAFFIC_MANAGER');
  const [adding, setAdding] = useState<'truck' | 'driver' | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const isOwner = hasRole(user, 'OWNER');
  const canAssign = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
  // A load with no truck yet starts on the suggestion; the carrier can change either dropdown.
  const sug = !x.truckId ? opts.suggested : null;
  const [truckId, setTruckId] = useState(x.truckId ?? sug?.truckId ?? '');
  const [driverId, setDriverId] = useState(x.driverId ?? sug?.driverId ?? '');
  const [reason, setReason] = useState('');
  const [blockedMsg, setBlockedMsg] = useState('');
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const truck = opts.trucks.find((t) => t.id === truckId);
  const driver = opts.drivers.find((d) => d.id === driverId);
  // Only trucks and drivers that can take this load right now: right truck type, documents valid, not on
  // another trip; drivers free with a valid licence whose class covers the chosen truck. The truck and
  // driver already on this load always stay in the list so a change can be undone.
  const readyTrucks = opts.trucks.filter(
    (t) => t.id === x.truckId || (t.matchesType && (t.status === 'READY' || t.status === 'EXPIRING')),
  );
  const readyDrivers = opts.drivers.filter(
    (d) => d.id === x.driverId || (d.status === 'FREE' && (!truck || licenceCovers(d.licenceClass, truck))),
  );
  const flagged = [
    truck?.status === 'BLOCKED' ? `${truck.number}: ${truck.note}` : '',
    driver?.status === 'BLOCKED' ? `${driver.name}: ${driver.note}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  const issue = blockedMsg || (flagged ? `Cannot assign without an override: ${flagged}.` : '');

  /** Why a truck cannot be picked for this shipment ('' when it can). */
  const truckWhyNot = (t: AssignTruck) =>
    !t.matchesType
      ? `it is a ${t.truckType}, the shipment needs ${load.truckType ?? 'another type'}`
      : t.status === 'BLOCKED' || t.status === 'ON_TRIP'
        ? t.note.charAt(0).toLowerCase() + t.note.slice(1)
        : '';
  const driverWhyNot = (dr: AssignDriver, forTruck?: AssignTruck) =>
    dr.status === 'BLOCKED' || dr.status === 'ON_TRIP'
      ? dr.note.charAt(0).toLowerCase() + dr.note.slice(1)
      : forTruck && !licenceCovers(dr.licenceClass, forTruck)
        ? `${dr.licenceClass ?? 'no'} licence does not cover a ${forTruck.truckType}`
        : '';
  // The lowest licence class that covers the chosen truck (or the shipment's truck type) for a new driver.
  const needClass = () => {
    const t = truck ?? { truckType: load.truckType ?? null, capacityKg: null };
    return ['LGV', 'MGV', 'HGV'].find((c) => licenceCovers(c, t)) ?? '';
  };
  const fresh = async () =>
    (await api<{ assignment: { trucks: AssignTruck[]; drivers: AssignDriver[] } }>(
      `/carrier/loads/${load.id}/assignment-options`,
    )).assignment;
  /** A truck was saved in the drawer: refresh the truck list only; select it if it can take the shipment. */
  const truckAdded = async (saved?: { id: string; number: string }) => {
    if (!saved) return;
    try {
      const list = (await fresh()).trucks;
      setTrucks(list);
      const row = list.find((t) => t.id === saved.id);
      const why = row ? truckWhyNot(row) : 'it is not in your available trucks';
      if (row && !why) {
        pickTruck(row.id, list);
        setNotice({ tone: 'ok', text: `${row.number} added and selected.` });
      } else setNotice({ tone: 'warn', text: `Saved. ${row?.number ?? saved.number} is not selectable: ${why}.` });
    } catch {
      setNotice({ tone: 'warn', text: 'Saved, but the truck list could not be refreshed. Reload the page.' });
    }
  };
  /** A driver was saved in the drawer: refresh the driver list only; select the driver if eligible for the chosen truck. */
  const driverAdded = async (saved?: { id: string; name: string }) => {
    if (!saved) return;
    try {
      const a = await fresh();
      setDrivers(a.drivers);
      const row = a.drivers.find((dr) => dr.id === saved.id);
      const forTruck = a.trucks.find((t) => t.id === truckId);
      const why = row ? driverWhyNot(row, forTruck) : 'they are not in your available drivers';
      if (row && !why) {
        setDriverId(row.id);
        setBlockedMsg('');
        setNotice({ tone: 'ok', text: `${row.name} added and selected.` });
      } else setNotice({ tone: 'warn', text: `Saved. ${row?.name ?? saved.name} is not selectable: ${why}.` });
    } catch {
      setNotice({ tone: 'warn', text: 'Saved, but the driver list could not be refreshed. Reload the page.' });
    }
  };

  const pickTruck = (id: string, list: AssignTruck[] = opts.trucks) => {
    setTruckId(id);
    setBlockedMsg('');
    const t = list.find((o) => o.id === id);
    const usual = t?.usualDriverId ? opts.drivers.find((d) => d.id === t.usualDriverId) : undefined;
    const cur = opts.drivers.find((d) => d.id === driverId);
    // A chosen driver whose licence doesn't cover the new truck is cleared.
    if (cur && t && cur.id !== x.driverId && !licenceCovers(cur.licenceClass, t)) setDriverId('');
    if (
      usual &&
      usual.status === 'FREE' &&
      t &&
      licenceCovers(usual.licenceClass, t) &&
      (!driverId || (cur && !licenceCovers(cur.licenceClass, t)))
    )
      setDriverId(usual.id);
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    setFields({});
    try {
      await api(`/carrier/loads/${load.id}/assign`, {
        method: 'POST',
        json: { truckId, driverId, override: issue && isOwner ? { reason } : undefined },
      });
      toast({
        tone: 'success',
        title: changing ? 'Truck and driver changed.' : 'Truck and driver assigned.',
        text: 'Next: issue the LR.',
      });
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'COMPLIANCE_BLOCKED') setBlockedMsg(err.body.message);
      else {
        const f = formErrors(err);
        setFields(f.fields);
        setError(f.message);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!canAssign)
    return <p className="text-sm text-ink-muted">Only the owner or traffic manager can assign a truck and driver.</p>;
  return (
    <div>
      {error && (
        <Banner tone="danger" className="mb-3">
          {error}
        </Banner>
      )}
      {notice && (
        <p
          role="status"
          data-testid="assign-notice"
          className={`mb-3 rounded-card border px-3 py-2 text-sm ${
            notice.tone === 'ok'
              ? 'border-tone-success-line bg-tone-success-bg text-tone-success-ink'
              : 'border-tone-action-line bg-tone-action-bg text-tone-action-ink'
          }`}
        >
          {notice.text}
        </p>
      )}
      {!readyTrucks.length && (
        <EmptyPick
          text="No available truck of this type with valid documents."
          canCreate={canCreate}
          label="+ Add new truck"
          onAdd={() => setAdding('truck')}
        />
      )}
      {!readyDrivers.length && (
        <EmptyPick
          text="No available driver can drive this truck."
          canCreate={canCreate}
          label="+ Add new driver"
          onAdd={() => setAdding('driver')}
        />
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <ComboField
          label="Truck"
          required
          value={truckId}
          error={fields.truckId}
          onChange={(v) => pickTruck(v)}
          placeholder={readyTrucks.length ? 'Select a truck' : 'No truck available'}
          options={readyTrucks.map((t) => ({
            value: t.id,
            label: `${t.number} · ${t.truckType}`,
            hint: t.status === 'EXPIRING' || t.status === 'ON_TRIP' || t.status === 'BLOCKED' ? t.note : 'All documents valid',
          }))}
          help={
            <FleetLinks
              canCreate={canCreate}
              addLabel="+ Add new truck"
              onAdd={() => setAdding('truck')}
              manageLabel="Manage all trucks"
              href="/carrier/fleet?tab=trucks"
            />
          }
        />
        <ComboField
          label="Driver"
          required
          value={driverId}
          error={fields.driverId}
          onChange={(v) => {
            setDriverId(v);
            setBlockedMsg('');
          }}
          placeholder={readyDrivers.length ? 'Select a driver' : 'No driver available'}
          options={readyDrivers.map((d) => ({
            value: d.id,
            label: `${d.name} · ${d.licenceClass ?? 'no licence'}`,
            hint: d.status === 'FREE' ? 'Free' : d.note,
          }))}
          help={
            <FleetLinks
              canCreate={canCreate}
              addLabel="+ Add new driver"
              onAdd={() => setAdding('driver')}
              manageLabel="Manage all drivers"
              href="/carrier/fleet?tab=drivers"
            />
          }
        />
      </div>
      {(driver || truck) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-btn bg-subtle px-3 py-2 text-xs text-ink-muted">
          {driver && (
            <span className="inline-flex items-center gap-1.5">
              Driver phone <PhoneLink phone={driver.phone} />
            </span>
          )}
          {truck && (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Chip tone={TRUCK_STATUS_UI[truck.status].tone}>{TRUCK_STATUS_UI[truck.status].label}</Chip>
              {truck.status === 'READY' ? 'All documents valid' : truck.note}
            </span>
          )}
        </div>
      )}
      {!x.truckId &&
        (opts.suggested ? (
          truckId === opts.suggested.truckId && driverId === opts.suggested.driverId ? (
            <p data-testid="assign-suggestion" className="mt-2 text-xs text-ink-muted">
              <strong className="text-brand-dark">Suggested:</strong> {opts.suggested.reason}. You can change either.
            </p>
          ) : (
            <p className="mt-2 text-xs text-ink-muted">
              <button
                type="button"
                data-testid="assign-use-suggestion"
                className="font-semibold text-brand-dark hover:underline"
                onClick={() => {
                  setTruckId(opts.suggested!.truckId);
                  setDriverId(opts.suggested!.driverId);
                  setBlockedMsg('');
                }}
              >
                Use suggestion
              </button>{' '}
              · {opts.suggested.reason}
            </p>
          )
        ) : (
          opts.noSuggestionReason && (
            <p data-testid="assign-no-suggestion" className="mt-2 text-xs text-ink-muted">
              No suggestion: {opts.noSuggestionReason}
            </p>
          )
        ))}
      {issue && (
        <div
          role="alert"
          className="mt-3 rounded-card border border-tone-danger-line bg-tone-danger-bg p-3 text-sm text-tone-danger-ink"
        >
          <div className="font-semibold">{issue}</div>
          {isOwner ? (
            <div className="mt-2 max-w-md text-ink">
              <TextField
                label={`Owner override (${user?.name}) – reason`}
                required
                value={reason}
                error={fields.override}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Insurance renewal paid; papers arrive today"
              />
              <p className="mt-1 text-xs text-ink-muted">Your name and this reason are recorded in the audit log.</p>
            </div>
          ) : (
            <p className="mt-1">Ask the owner to assign this truck and driver with an override, or pick another.</p>
          )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          loading={busy}
          disabled={!truckId || !driverId || (!!issue && (!isOwner || !reason.trim()))}
          onClick={submit}
        >
          {issue ? 'Assign with owner override' : changing ? 'Change truck and driver' : 'Assign truck and driver'}
        </Button>
      </div>
      {canCreate && (
        <>
          <TruckDrawer
            target={adding === 'truck' ? 'new' : null}
            defaults={{ truckType: load.truckType ?? '' }}
            canManage
            onClose={() => setAdding(null)}
            onSaved={truckAdded}
          />
          <DriverDrawer
            target={adding === 'driver' ? 'new' : null}
            defaults={{ licenceClass: needClass() }}
            canManage
            canApproveUpi={false}
            canVerifyUpi={false}
            onClose={() => setAdding(null)}
            onSaved={driverAdded}
          />
        </>
      )}
    </div>
  );
}

/** Under a select: the quick-add button (traffic manager only) and a link to the full list in a new tab. */
function FleetLinks({
  canCreate,
  addLabel,
  onAdd,
  manageLabel,
  href,
}: {
  canCreate: boolean;
  addLabel: string;
  onAdd: () => void;
  manageLabel: string;
  href: string;
}) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {canCreate && (
        <button type="button" onClick={onAdd} className="font-semibold text-brand-dark underline-offset-2 hover:underline touch:min-h-[44px]">
          {addLabel}
        </button>
      )}
      <Link href={href} target="_blank" rel="noopener" className="text-ink-muted underline-offset-2 hover:underline">
        {manageLabel}
      </Link>
    </span>
  );
}

/** Nothing to pick: say why, and give the traffic manager the way forward. */
function EmptyPick({ text, canCreate, label, onAdd }: { text: string; canCreate: boolean; label: string; onAdd: () => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-brand-soft p-3 text-sm">
      <span>
        {text}
        {!canCreate && <span className="text-ink-muted"> Ask your traffic manager to add one.</span>}
      </span>
      {canCreate && (
        <Button type="button" variant="secondary" onClick={onAdd}>
          {label}
        </Button>
      )}
    </div>
  );
}
