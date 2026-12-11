'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApi } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { LANGUAGE_LABELS } from '@/constants/master.constants';
import { prettyDate } from '@/utils/format.utils';
import {
  DOC_STATE_UI,
  DRIVER_ACCESS_UI,
  DRIVER_STATUS_UI,
  ASSOCIATION_LABEL,
  ASSOCIATION_OPTIONS,
  EMPTY_DRIVER_FORM,
  LICENCE_CLASS_OPTIONS,
} from '@/constants/carrier.constants';
import type { Driver, DriverForm, Truck } from '@/types/carrier.types';
import { openProtectedFile, photoProblem, postForm } from '@/utils/driver.utils';
import { driverToForm } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { DataTable, td } from '@/components/masters/Table';
import { DriverAccessPanel } from '@/components/carrier/DriverAccessPanel';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { FormError, useDrawerForm } from '@/hooks/useDrawerForm';

function UpiCell({ x }: { x: Driver }) {
  if (!x.upi.id) return <span className="text-ink-muted">Not added</span>;
  return (
    <div>
      <div className="whitespace-nowrap">{x.upi.id}</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {x.upi.verified ? <Chip tone="success">Verified</Chip> : <Chip tone="action">Not verified</Chip>}
        {x.upi.pending && <Chip tone="action">Change waiting</Chip>}
      </div>
    </div>
  );
}

export function DriversTab({
  canManage,
  canApproveUpi,
  canVerifyUpi,
  addSignal,
}: {
  canManage: boolean;
  canApproveUpi: boolean;
  canVerifyUpi: boolean;
  addSignal: number;
}) {
  const { user } = useAuth();
  const canAccess = can(user, 'driver.manage_access');
  const [showInactive, setShowInactive] = useState(false);
  const list = useApi<{ drivers: Driver[] }>(`/carrier/drivers?includeInactive=${showInactive}`);
  const d = useDrawerForm<Driver, DriverForm>(EMPTY_DRIVER_FORM, driverToForm);
  const [reference, setReference] = useState('');
  const trucks = useApi<{ trucks: Truck[] }>('/carrier/trucks');
  const [licenceFile, setLicenceFile] = useState<File | null>(null);
  const [licenceError, setLicenceError] = useState('');
  const licenceInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (addSignal > 0) d.open('new');
  }, [addSignal]);
  useEffect(() => {
    setReference('');
    setLicenceFile(null);
    setLicenceError('');
  }, [d.editing]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const res = d.isNew
      ? await d.send('/carrier/drivers', 'POST', d.form, `${d.form.name || 'Driver'} added.`)
      : await d.send<{ driver: Driver }>(`/carrier/drivers/${d.current!.id}`, 'PATCH', d.form, 'Driver saved.');
    if (res) {
      // The optional licence file goes up after the driver exists.
      const id = d.isNew ? (res as { driver?: Driver }).driver?.id : d.current!.id;
      if (licenceFile && id) {
        try {
          const form = new FormData();
          form.append('file', licenceFile);
          await postForm(`/carrier/drivers/${id}/licence`, form);
        } catch {
          setLicenceError('The driver was saved, but the licence file did not upload. Open the driver and try again.');
        }
      }
      list.reload();
    }
  };
  const action = async (path: string, body: unknown, done: string) => {
    if (await d.send(path, 'POST', body, done)) list.reload();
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
        title="Couldn't load drivers"
        action={
          <Button variant="secondary" onClick={list.reload}>
            Try again
          </Button>
        }
      >
        {list.error}
      </EmptyState>
    );
  const rows = list.data?.drivers ?? [];
  const cur = d.current;
  const upiChanged = !!cur?.upi.id && d.form.upiId.trim().toLowerCase() !== cur.upi.id;

  return (
    <>
      <div className="flex justify-end px-4 pt-3">
        <label className="flex min-h-[36px] items-center gap-2 text-[13px] text-ink-muted">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="h-4 w-4 accent-brand"
          />
          Show deactivated
        </label>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          title="No drivers yet"
          action={canManage ? <Button onClick={() => d.open('new')}>Add a driver</Button> : undefined}
        >
          Give a driver the driver app from their row to let them record trip steps, problems and the POD themselves.
        </EmptyState>
      ) : (
        <DataTable
          label="Drivers"
          headers={[
            'ID',
            'Name',
            'Mobile',
            'Licence',
            'Language',
            'UPI for advances',
            'Current shipment',
            'Status',
            'Driver app',
            '',
          ]}
        >
          {rows.map((x) => {
            const ui = DRIVER_STATUS_UI[x.status];
            return (
              <tr key={x.id} className={x.isActive ? '' : 'text-ink-muted'}>
                <td className={`${td} whitespace-nowrap tabular text-xs`}>{x.code}</td>
                <td className={`${td} font-semibold`}>
                  {x.name}
                  {x.associationType && (
                    <div className="text-xs font-normal text-ink-muted">
                      {ASSOCIATION_LABEL[x.associationType] ?? x.associationType}
                    </div>
                  )}
                </td>
                <td className={`${td} whitespace-nowrap`}>{prettyPhone(x.phone)}</td>
                <td className={`${td} whitespace-nowrap`}>
                  <div>
                    {x.licenceClass ?? '—'} · {x.licenceState === 'EXPIRED' ? 'Expired' : 'Valid to'}{' '}
                    {prettyDate(x.licenceExpiry)}
                  </div>
                  <div className="text-xs text-ink-muted tabular">{x.licenceNumber ?? 'Number missing'}</div>
                </td>
                <td className={td}>{LANGUAGE_LABELS[x.language] ?? x.language}</td>
                <td className={td}>
                  <UpiCell x={x} />
                </td>
                <td className={td}>{x.currentTrip ?? '—'}</td>
                <td className={td}>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                  {x.status === 'BLOCKED' && <div className="mt-1 text-xs text-ink-muted">{x.note}</div>}
                </td>
                <td className={td}>
                  <Chip tone={DRIVER_ACCESS_UI[x.access.status].tone}>{DRIVER_ACCESS_UI[x.access.status].label}</Chip>
                </td>
                <td className={`${td} text-right`}>
                  {(canManage || canApproveUpi || canVerifyUpi) && (
                    <Button size="sm" variant="ghost" onClick={() => d.open(x)} aria-label={`Open ${x.name}`}>
                      {canManage ? 'Edit' : 'Open'}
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
        title={d.isNew ? 'Add driver' : (cur?.name ?? '')}
        subtitle="A licence that is expired or missing blocks the driver from new shipments."
        dirty={d.dirty}
        onClose={d.close}
        onSubmit={save}
        footer={
          canManage ? (
            <>
              <Button type="submit" loading={d.busy}>
                {d.isNew ? 'Save driver' : upiChanged ? 'Save and ask for approval' : 'Save changes'}
              </Button>
              {cur && (
                <Button
                  variant={cur.isActive ? 'danger' : 'secondary'}
                  disabled={d.busy}
                  onClick={async () => {
                    if (
                      await d.send(
                        `/carrier/drivers/${cur.id}`,
                        'PATCH',
                        { isActive: !cur.isActive },
                        cur.isActive ? `${cur.name} deactivated.` : `${cur.name} reactivated.`,
                      )
                    )
                      list.reload();
                  }}
                >
                  {cur.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        <FormError message={d.formError} />

        {cur?.upi.pending && (
          <div
            role="status"
            className="rounded-xl border border-[#F2D3A8] bg-tone-action-bg px-4 py-3 text-sm text-[#6B2E08]"
          >
            <strong>UPI change waiting for a second person.</strong> {cur.upi.pending.byName} asked to change{' '}
            {cur.upi.id} to <strong>{cur.upi.pending.upiId}</strong>.
            {cur.upi.pending.byMe ? (
              <p className="mt-1">You asked for this change, so someone else must approve it.</p>
            ) : canApproveUpi ? (
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={d.busy}
                  onClick={() =>
                    action(
                      `/carrier/drivers/${cur.id}/upi/approve`,
                      {},
                      'UPI change approved. Verify the new ID before the next advance.',
                    )
                  }
                >
                  Approve change
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={d.busy}
                  onClick={() => action(`/carrier/drivers/${cur.id}/upi/reject`, {}, 'UPI change rejected.')}
                >
                  Reject
                </Button>
              </div>
            ) : null}
          </div>
        )}

        {cur?.upi.id && !cur.upi.verified && !cur.upi.pending && canVerifyUpi && (
          <div className="rounded-xl bg-brand-soft p-3.5 text-sm">
            <strong>Verify {cur.upi.id} before the first advance.</strong>
            <p className="mb-2.5 mt-1 text-[13px] text-ink-muted">
              Send ₹1 to this UPI ID from your bank app and enter the UPI reference here. Payments to the driver from
              the app come once a payment provider is connected.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[200px] flex-1">
                <TextField
                  label="UPI reference of the ₹1 payment"
                  value={reference}
                  onChange={(e) => setReference(e.target.value.replace(/\s/g, ''))}
                  error={d.errors.reference}
                  placeholder="e.g. 432198765012"
                />
              </div>
              <Button
                variant="secondary"
                disabled={d.busy}
                onClick={() => action(`/carrier/drivers/${cur.id}/upi/verify`, { reference }, 'UPI ID verified.')}
              >
                Mark verified
              </Button>
            </div>
          </div>
        )}

        <fieldset disabled={!canManage} className="flex flex-col gap-[18px]">
          {cur && (
            <p className="text-[13px] text-ink-muted">
              Driver ID <strong className="tabular text-ink">{cur.code}</strong>
            </p>
          )}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <TextField
              label="Name"
              required
              value={d.form.name}
              onChange={(e) => d.set('name', e.target.value)}
              error={d.errors.name}
            />
            <SelectField
              label="Works with you as"
              optional
              value={d.form.associationType}
              onChange={(e) => d.set('associationType', e.target.value)}
              error={d.errors.associationType}
            >
              <option value="">Not set</option>
              {ASSOCIATION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="grid grid-cols-[88px_1fr] gap-3.5 sm:grid-cols-[88px_1fr_1fr]">
            <TextField
              label="Code"
              value={d.form.countryCode}
              onChange={(e) => d.set('countryCode', e.target.value.trim())}
              error={d.errors.countryCode}
              placeholder="+91"
            />
            <TextField
              label="Mobile (WhatsApp)"
              required
              inputMode="tel"
              value={d.form.phone}
              onChange={(e) => d.set('phone', e.target.value)}
              error={d.errors.phone}
              placeholder="98765 43210"
              help="Shipment details and status buttons go here."
            />
            <TextField
              label="Alternate mobile"
              optional
              inputMode="tel"
              value={d.form.altPhone}
              onChange={(e) => d.set('altPhone', e.target.value)}
              error={d.errors.altPhone}
              className="col-span-2 sm:col-span-1"
            />
          </div>
          <TextField
            label="Address"
            optional
            value={d.form.address}
            onChange={(e) => d.set('address', e.target.value)}
            error={d.errors.address}
          />
          <TextField
            label="Licence number"
            required
            value={d.form.licenceNumber}
            onChange={(e) => d.set('licenceNumber', e.target.value.toUpperCase())}
            error={d.errors.licenceNumber}
            placeholder="TN09 2019 0012345"
          />
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <SelectField
              label="Vehicle class"
              required
              value={d.form.licenceClass}
              onChange={(e) => d.set('licenceClass', e.target.value)}
              error={d.errors.licenceClass}
            >
              <option value="">Choose the vehicle class</option>
              {LICENCE_CLASS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SelectField>
            <div>
              <TextField
                label="Licence valid to"
                required
                type="date"
                value={d.form.licenceExpiry}
                onChange={(e) => d.set('licenceExpiry', e.target.value)}
                error={d.errors.licenceExpiry}
              />
              {cur && !d.dirty && (
                <div className="mt-1">
                  <Chip tone={DOC_STATE_UI[cur.licenceState].tone}>{DOC_STATE_UI[cur.licenceState].label}</Chip>
                </div>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <TextField
              label="Licence issued by (state)"
              optional
              value={d.form.licenceIssuingState}
              onChange={(e) => d.set('licenceIssuingState', e.target.value)}
              error={d.errors.licenceIssuingState}
              placeholder="Tamil Nadu"
            />
            <TextField
              label="Licence issue date"
              optional
              type="date"
              value={d.form.licenceIssueDate}
              onChange={(e) => d.set('licenceIssueDate', e.target.value)}
              error={d.errors.licenceIssueDate}
            />
          </div>
          <div>
            <span className="mb-1 block text-[13px] font-medium">
              Licence file <span className="font-normal text-ink-muted">(optional)</span>
            </span>
            <input
              ref={licenceInput}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="sr-only"
              tabIndex={-1}
              aria-label="Licence file"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                const problem = photoProblem(f);
                setLicenceError(problem);
                setLicenceFile(problem ? null : f);
                e.target.value = '';
              }}
            />
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <Button type="button" size="sm" variant="secondary" onClick={() => licenceInput.current?.click()}>
                {cur?.licenceFile || licenceFile ? 'Replace file' : 'Choose file'}
              </Button>
              {licenceFile ? (
                <span>{licenceFile.name} (saved with the driver)</span>
              ) : cur?.licenceFile ? (
                <>
                  <span>{cur.licenceFile.fileName}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => openProtectedFile(`/carrier/drivers/${cur.id}/licence/file`).catch(() => undefined)}
                  >
                    View
                  </Button>
                </>
              ) : (
                <span className="text-ink-muted">JPG, PNG, WebP or PDF, up to 5 MB.</span>
              )}
            </div>
            {licenceError && (
              <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger">
                {licenceError}
              </p>
            )}
          </div>
          <SelectField
            label="Usual truck"
            optional
            value={d.form.usualTruckId}
            onChange={(e) => d.set('usualTruckId', e.target.value)}
            error={d.errors.usualTruckId}
          >
            <option value="">None</option>
            {(trucks.data?.trucks ?? [])
              .filter((t) => t.isActive)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.number} · {t.truckType}
                </option>
              ))}
          </SelectField>
          <TextField
            label="Email"
            optional
            type="email"
            value={d.form.email}
            onChange={(e) => d.set('email', e.target.value.trim())}
            error={d.errors.email}
            placeholder="driver@example.com"
            help="Used to sign the driver in to the driver app."
          />
          <SelectField
            label="Message language"
            value={d.form.language}
            onChange={(e) => d.set('language', e.target.value)}
            error={d.errors.language}
          >
            {Object.entries(LANGUAGE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </SelectField>
          <TextField
            label="UPI ID for advances"
            optional
            value={d.form.upiId}
            onChange={(e) => d.set('upiId', e.target.value.trim())}
            error={d.errors.upiId}
            placeholder="name@okaxis"
            help={
              upiChanged
                ? 'Changing a UPI ID needs a second person to approve it.'
                : 'Advances are paid only to a verified UPI ID.'
            }
          />
        </fieldset>
        {cur && canAccess && cur.isActive && <DriverAccessPanel key={cur.id} driver={cur} onChanged={list.reload} />}
      </Drawer>
    </>
  );
}
