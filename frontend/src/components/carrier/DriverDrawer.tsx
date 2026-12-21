'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { LANGUAGE_LABELS } from '@/constants/master.constants';
import { DOC_STATE_UI, EMPTY_DRIVER_FORM, LICENCE_CLASS_OPTIONS } from '@/constants/carrier.constants';
import type { Driver, DriverForm } from '@/types/carrier.types';
import { driverToForm } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { FormError, useDrawerForm } from '@/hooks/useDrawerForm';

/**
 * The one add / edit driver drawer: used by the fleet page and by the quick-add on the assign step.
 * `target` is a driver (edit), 'new' (add) or null (closed); `defaults` pre-fills a new driver.
 * `onSaved` runs after every successful change with the driver the server returned (when it returns one).
 */
export function DriverDrawer({
  target,
  defaults,
  canManage,
  canApproveUpi,
  canVerifyUpi,
  onClose,
  onSaved,
}: {
  target: Driver | 'new' | null;
  defaults?: Partial<DriverForm>;
  canManage: boolean;
  canApproveUpi: boolean;
  canVerifyUpi: boolean;
  onClose: () => void;
  onSaved: (driver?: Driver) => void;
}) {
  const d = useDrawerForm<Driver, DriverForm>(EMPTY_DRIVER_FORM, driverToForm);
  const [reference, setReference] = useState('');

  useEffect(() => {
    if (target) d.open(target, defaults);
    else d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  useEffect(() => setReference(''), [d.editing]);

  const close = () => {
    d.close();
    onClose();
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const res = d.isNew
      ? await d.send<{ driver: Driver }>('/carrier/drivers', 'POST', d.form, `${d.form.name || 'Driver'} added.`)
      : await d.send<{ driver: Driver }>(`/carrier/drivers/${d.current!.id}`, 'PATCH', d.form, 'Driver saved.');
    if (res) {
      onSaved(res.driver);
      onClose();
    }
  };
  const action = async (path: string, body: unknown, done: string) => {
    if (await d.send(path, 'POST', body, done)) {
      onSaved();
      onClose();
    }
  };
  const cur = d.current;
  const upiChanged = !!cur?.upi.id && d.form.upiId.trim().toLowerCase() !== cur.upi.id;

  return (
      <Drawer
        open={d.editing !== null}
        title={d.isNew ? 'Add driver' : (cur?.name ?? '')}
        subtitle="A licence that is expired or missing blocks the driver from new shipments."
        dirty={d.dirty}
        onClose={close}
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
                    ) {
                      onSaved();
                      onClose();
                    }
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
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <TextField
              label="Name"
              required
              value={d.form.name}
              onChange={(e) => d.set('name', e.target.value)}
              error={d.errors.name}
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
          </div>
          <TextField
            label="Licence number"
            required
            value={d.form.licenceNumber}
            onChange={(e) => d.set('licenceNumber', e.target.value.toUpperCase())}
            error={d.errors.licenceNumber}
            placeholder="TN09 2019 0012345"
            help="As printed on the licence. Older formats like 5/1234/2005 are fine."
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
      </Drawer>
  );
}
