'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { LANGUAGE_LABELS } from '@/constants/master.constants';
import { DOC_STATE_UI, DRIVER_LOGIN_UI, EMPTY_DRIVER_FORM, LICENCE_CLASS_OPTIONS } from '@/constants/carrier.constants';
import type { Driver, DriverAppLogin, DriverAppNotice, DriverForm } from '@/types/carrier.types';
import { driverToForm } from '@/utils/carrier.utils';
import { prettyPhone } from '@/utils/format.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Dialog } from '@/components/ui/Dialog';
import { Drawer } from '@/components/ui/Drawer';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { DriverAllowanceBox } from '@/components/carrier/DriverAllowanceBox';
import { DriverLeaveBox } from '@/components/carrier/DriverLeaveBox';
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
  canInviteApp = false,
  canApproveUpi,
  canVerifyUpi,
  onClose,
  onSaved,
}: {
  target: Driver | 'new' | null;
  defaults?: Partial<DriverForm>;
  canManage: boolean;
  /** Shows the driver app box (invite, reset password) on a saved driver. */
  canInviteApp?: boolean;
  canApproveUpi: boolean;
  canVerifyUpi: boolean;
  onClose: () => void;
  onSaved: (driver?: Driver) => void;
}) {
  const d = useDrawerForm<Driver, DriverForm>(EMPTY_DRIVER_FORM, driverToForm);
  const [reference, setReference] = useState('');
  const [link, setLink] = useState<{ url: string; reset: boolean; phone: string } | null>(null);
  /** Set when a saved change affects the driver's app sign-in: the drawer then says how, until Done. */
  const [changed, setChanged] = useState<{ driver: Driver; notice: DriverAppNotice } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  /** Set once a new driver is saved: the drawer then shows their sign-in details until Done. */
  const [added, setAdded] = useState<{ driver: Driver; appLogin: DriverAppLogin } | null>(null);

  useEffect(() => {
    setAdded(null);
    setChanged(null);
    setLink(null);
    if (target) d.open(target, defaults);
    else d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  useEffect(() => {
    setReference('');
    setLink(null);
    setConfirmReset(false);
  }, [d.editing]);

  const close = () => {
    d.close();
    onClose();
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (d.isNew) {
      const res = await d.send<{ driver: Driver; appLogin: DriverAppLogin }>(
        '/carrier/drivers',
        'POST',
        d.form,
        `${d.form.name || 'Driver'} added.`,
        true,
      );
      if (res) {
        setAdded(res);
        onSaved(res.driver);
      }
      return;
    }
    await update(d.form, 'Driver saved.');
  };
  /** Saves a change to this driver; stays open only when the carrier must be told about the app sign-in. */
  const update = async (body: unknown, done: string) => {
    const res = await d.send<{ driver: Driver; appNotice?: DriverAppNotice }>(
      `/carrier/drivers/${d.current!.id}`,
      'PATCH',
      body,
      done,
      true,
    );
    if (!res) return;
    onSaved(res.driver);
    if (res.appNotice) setChanged({ driver: res.driver, notice: res.appNotice });
    else onClose();
  };
  /** Makes the one-time app link and keeps the drawer open to show it. */
  const invite = async (id: string) => {
    const res = await d.send<{ invitePath: string; phone: string; hadLogin: boolean }>(
      `/carrier/drivers/${id}/invite`,
      'POST',
      {},
      'Link ready. Send it to the driver.',
      true,
    );
    setConfirmReset(false);
    if (res) {
      setLink({ url: `${window.location.origin}${res.invitePath}`, reset: res.hadLogin, phone: res.phone });
      onSaved();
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

  if (added) {
    const { driver, appLogin } = added;
    return (
      <Drawer
        open={d.editing !== null}
        title="Driver added"
        subtitle={driver.name}
        onClose={close}
        onSubmit={(e) => e.preventDefault()}
        closeLabel="Done"
      >
        <div className="rounded-card bg-brand-soft p-3.5 text-sm" data-testid="driver-added">
          {appLogin.invitePath !== null ? (
            <>
              <strong>Driver app sign-in</strong>
              <InviteLink
                url={`${window.location.origin}${appLogin.invitePath}`}
                intro="Send this link on WhatsApp. "
                phone={appLogin.phone}
              />
            </>
          ) : (
            <p role="status">
              <strong>{driver.name} was added.</strong> {appLogin.reason}
            </p>
          )}
        </div>
      </Drawer>
    );
  }

  if (changed) {
    const { driver, notice } = changed;
    return (
      <Drawer
        open={d.editing !== null}
        title="Driver saved"
        subtitle={driver.name}
        onClose={close}
        onSubmit={(e) => e.preventDefault()}
        closeLabel="Done"
      >
        <FormError message={d.formError} />
        <div className="rounded-card bg-tone-action-bg p-3.5 text-sm text-tone-action-ink" data-testid="driver-app-changed">
          {notice.linkStopped && (
            <p role="status">
              <strong>The old app link no longer works.</strong>{' '}
              {driver.isActive ? 'Invite the driver again to send a new one.' : 'Reactivate the driver, then invite them again.'}
            </p>
          )}
          {notice.stillSignsInWith && (
            <p role="status">
              <strong>The driver still signs in with {prettyPhone(notice.stillSignsInWith)}</strong> until they set a new
              password from a reset link. Then they sign in with {prettyPhone(driver.phone)}.
            </p>
          )}
        </div>
        {link ? (
          <InviteLink url={link.url} intro="Send this link on WhatsApp. " phone={link.phone} />
        ) : (
          canInviteApp &&
          driver.isActive && (
            <Button className="self-start" data-testid="driver-invite-again" disabled={d.busy} onClick={() => invite(driver.id)}>
              {notice.stillSignsInWith ? 'Reset password and get link' : 'Invite again'}
            </Button>
          )
        )}
      </Drawer>
    );
  }

  return (
    <>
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
                  onClick={() =>
                    update(
                      { isActive: !cur.isActive },
                      cur.isActive ? `${cur.name} deactivated.` : `${cur.name} reactivated.`,
                    )
                  }
                >
                  {cur.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        <FormError message={d.formError} />

        {cur && canInviteApp && cur.isActive && (
          <div className="rounded-card bg-brand-soft p-3.5 text-sm" data-testid="driver-app-box">
            <div className="flex flex-wrap items-center gap-2">
              <strong>Driver app</strong>
              <span data-testid="driver-login-state">
                <Chip tone={DRIVER_LOGIN_UI[cur.login].tone}>{DRIVER_LOGIN_UI[cur.login].label}</Chip>
              </span>
            </div>
            {link ? (
              <InviteLink
                url={link.url}
                intro={link.reset ? 'Send this link so the driver can set a new password. ' : 'Send this link on WhatsApp. '}
                phone={link.phone}
              />
            ) : (
              <div className="mt-2.5">
                {cur.login === 'ACTIVE' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    data-testid="driver-reset-btn"
                    disabled={d.busy}
                    onClick={() => setConfirmReset(true)}
                  >
                    Reset driver password
                  </Button>
                ) : (
                  <Button size="sm" data-testid="driver-invite-btn" disabled={d.busy} onClick={() => invite(cur.id)}>
                    Invite driver to the app
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {cur?.upi.pending && (
          <div
            role="status"
            className="rounded-card border border-tone-action-line bg-tone-action-bg px-4 py-3 text-sm text-tone-action-ink"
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
          <div className="rounded-card bg-brand-soft p-3.5 text-sm">
            <strong>Verify {cur.upi.id} before the first advance.</strong>
            <p className="mb-2.5 mt-1 text-sm text-ink-muted">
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

        <fieldset disabled={!canManage} className="flex flex-col gap-3">
          <h3 className="text-xs font-semibold text-ink-muted">Contact</h3>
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
              help={
                cur?.login === 'ACTIVE' && d.form.phone !== prettyPhone(cur.phone)
                  ? `The driver still signs in with ${prettyPhone(cur.phone)} until their password is reset.`
                  : 'Shipment details and status buttons go here.'
              }
            />
          </div>
          <h3 className="mt-1 border-t border-line pt-3 text-xs font-semibold text-ink-muted">Licence</h3>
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
          <h3 className="mt-1 border-t border-line pt-3 text-xs font-semibold text-ink-muted">Messages and payments</h3>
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
        {cur && <DriverAllowanceBox driverId={cur.id} current={cur.tripAllowance} canManage={canManage} onChanged={() => onSaved()} />}
        {cur && <DriverLeaveBox driverId={cur.id} canManage={canManage} onChanged={() => onSaved()} />}
      </Drawer>
      <Dialog
        open={confirmReset && !!cur}
        title="Reset driver password?"
        onClose={() => setConfirmReset(false)}
        actions={
          <>
            <Button variant="secondary" data-autofocus onClick={() => setConfirmReset(false)}>
              Keep password
            </Button>
            <Button variant="danger" data-testid="driver-reset-confirm" loading={d.busy} onClick={() => cur && invite(cur.id)}>
              Reset and get link
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed">
          {cur?.name} will be signed out everywhere once they use the new link, and the old password stops working. They
          will be told you reset it.
        </p>
      </Dialog>
    </>
  );
}

/** The one-time driver app link with Copy; shown after adding a driver and after an invite or reset. */
function InviteLink({ url, intro, phone }: { url: string; intro: string; phone: string }) {
  const toast = useToast();
  return (
    <div className="mt-2.5 flex flex-col gap-2.5">
      <p className="text-sm text-ink-muted">
        {intro}It works once and expires in 7 days. The driver signs in with {prettyPhone(phone)}.
      </p>
      <TextField
        label="Invite link"
        readOnly
        value={url}
        data-testid="driver-invite-link"
        onFocus={(e) => e.currentTarget.select()}
      />
      <Button
        variant="secondary"
        className="self-start"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            toast({ tone: 'success', title: 'Link copied.' });
          } catch {
            toast({ tone: 'info', title: 'Select the link and copy it.' });
          }
        }}
      >
        Copy link
      </Button>
    </div>
  );
}
