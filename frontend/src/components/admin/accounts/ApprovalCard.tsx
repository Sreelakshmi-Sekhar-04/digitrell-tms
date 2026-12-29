'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { GSTIN_RE, PAN_RE, adminApi, errorText, fieldErrors } from '@/utils/admin.utils';
import type { ApprovalContext, CompanyDetail, InviteResult } from '@/types/admin.types';

interface Props {
  company: CompanyDetail['company'];
  approval: ApprovalContext;
  canWrite: boolean;
  onApproved: (invite: InviteResult, who: string) => Promise<void>;
}

/** A carrier a shipper added: who added it, and (platform admins) the form that gives its owner a login. Staff never set a password. */
export function ApprovalCard({ company, approval, canWrite, onApproved }: Props) {
  const [f, setF] = useState({
    name: company.name,
    gstin: company.gstin ?? approval.gstin ?? '',
    pan: company.pan ?? approval.pan ?? '',
    address: company.address ?? '',
    phone: company.phone ?? '',
    adminName: '',
    adminEmail: '',
    adminPhone: '',
    verificationNote: '',
  });
  const [duplicate, setDuplicate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF((s) => ({ ...s, [k]: e.target.value }));
    // A confirmation is for one name: a new name is checked again.
    if (k === 'name') {
      setDuplicate('');
      setConfirmed(false);
    }
  };
  const shippers = approval.addedBy.map((a) => a.name).join(', ');
  const withTax = approval.addedBy.filter((a) => a.gstin || a.pan);

  const submit = async () => {
    const e: Record<string, string> = {};
    const gstin = f.gstin.trim().toUpperCase();
    const pan = f.pan.trim().toUpperCase();
    if (!f.name.trim()) e.name = 'Enter the company name.';
    if (!gstin) e.gstin = 'Enter the GSTIN.';
    else if (!GSTIN_RE.test(gstin)) e.gstin = 'Enter a 15-character GSTIN, e.g. 33AABCK1234F1Z5.';
    if (pan && !PAN_RE.test(pan)) e.pan = 'Enter a 10-character PAN, e.g. AABCK1234F.';
    if (!f.adminName.trim()) e.adminName = 'Enter the owner name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.adminEmail.trim())) e.adminEmail = 'Enter a valid email, like name@company.com.';
    if (!f.verificationNote.trim()) e.verificationNote = 'Enter how you verified this carrier.';
    if (duplicate && !confirmed) e.confirm = 'Tick the box to say this is a different company.';
    setErrors(e);
    setFormError('');
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await adminApi<InviteResult & { firstAdmin: { name: string } }>(`/companies/${company.id}/approve`, { method: 'POST', json: { ...f, gstin, pan, confirmDuplicateName: confirmed } });
      await onApproved(r, r.firstAdmin.name);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields.duplicateName) setDuplicate(fields.duplicateName);
      setErrors(fields);
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-4 p-5" data-testid="approval-card">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold">Waiting for approval</h2>
        <p className="text-sm text-ink-muted">A shipper added this carrier. Nobody at the carrier can sign in yet.</p>
        <p className="text-sm" data-testid="added-by">
          Added by: {shippers || 'no shipper has it listed now'}
        </p>
        <p className="text-sm text-ink-muted" data-testid="unverified-note">
          Company name, contact mobile and address are not verified. Other shippers may have given a different mobile. Get the owner&apos;s number from an independent source.
        </p>
        {withTax.length > 0 && (
          <ul className="text-sm" data-testid="shipper-tax">
            {withTax.map((a) => (
              <li key={a.shipperId} className="break-all">
                {a.name} recorded (not verified): GSTIN {a.gstin ?? 'none'}, PAN {a.pan ?? 'none'}
              </li>
            ))}
          </ul>
        )}
        {(approval.gstinDisputed || approval.panDisputed) && (
          <p role="alert" className="text-sm font-semibold text-tone-danger" data-testid="tax-disputed">
            Shippers disagree on the {[approval.gstinDisputed && 'GSTIN', approval.panDisputed && 'PAN'].filter(Boolean).join(' and ')}, so it is not filled in. Check it with the carrier.
          </p>
        )}
      </div>
      {!canWrite ? (
        <p className="text-sm">Only a platform admin can approve a carrier. Your role is read-only.</p>
      ) : (
        <form
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            void submit();
          }}
          className="flex max-w-3xl flex-col gap-4"
        >
          <TextField label="Company name" required value={f.name} onChange={set('name')} error={errors.name} data-testid="approve-name" />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="GSTIN" required value={f.gstin} onChange={set('gstin')} error={errors.gstin} placeholder="33AABCK1234F1Z5" data-testid="approve-gstin" />
            <TextField label="PAN" optional value={f.pan} onChange={set('pan')} error={errors.pan} placeholder="AABCK1234F" data-testid="approve-pan" />
          </div>
          <TextField label="Registered address, with city" optional value={f.address} onChange={set('address')} error={errors.address} />
          <TextField label="Contact mobile" optional inputMode="tel" value={f.phone} onChange={set('phone')} error={errors.phone} />
          <h3 className="text-sm font-bold">Owner login</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Owner name" required value={f.adminName} onChange={set('adminName')} error={errors.adminName} data-testid="approve-admin-name" />
            <TextField label="Owner email (their login)" required type="email" value={f.adminEmail} onChange={set('adminEmail')} error={errors.adminEmail} data-testid="approve-admin-email" />
            <TextField label="Owner mobile" optional inputMode="tel" value={f.adminPhone} onChange={set('adminPhone')} error={errors.adminPhone} data-testid="approve-admin-phone" />
          </div>
          <TextField
            label="How did you verify this carrier?"
            required
            maxLength={300}
            value={f.verificationNote}
            onChange={set('verificationNote')}
            error={errors.verificationNote}
            help="Saved in the audit log with your name."
            data-testid="approve-note"
          />
          {duplicate && (
            <div role="alert" className="flex flex-col gap-2 rounded-btn bg-tone-danger-bg p-3 text-sm text-tone-danger" data-testid="duplicate-name">
              <p className="font-semibold">{duplicate}</p>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={confirmed} onChange={(ev) => setConfirmed(ev.target.checked)} data-testid="confirm-duplicate" />
                <span>I have checked: this is a different company. Approve anyway.</span>
              </label>
              {errors.confirm && <p className="font-semibold">{errors.confirm}</p>}
            </div>
          )}
          <p className="text-xs text-ink-muted">The owner sets their own password from a one-time link. Staff never choose or see it.</p>
          {formError && !duplicate && !Object.keys(errors).length && (
            <p role="alert" className="text-sm font-semibold text-tone-danger">
              {formError}
            </p>
          )}
          <div>
            <Button type="submit" loading={busy} data-testid="approve-submit">
              Approve and create login
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
