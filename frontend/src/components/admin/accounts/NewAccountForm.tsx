'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { FIRST_ADMIN_ROLE_LABELS } from '@/constants/admin.constants';
import { GSTIN_RE, PAN_RE, adminApi, errorText, fieldErrors } from '@/utils/admin.utils';
import type { CompanyType, InviteResult } from '@/types/admin.types';
import { useAdminAuth } from '../AdminAuth';
import { InviteLink } from './InviteLink';

const EMPTY = { type: 'SHIPPER', name: '', gstin: '', pan: '', address: '', phone: '', adminName: '', adminEmail: '', adminPhone: '', approvalLimit: '' };

/** Onboard a shipper or carrier: the company and its first admin, who is invited (staff never set a password). */
export function NewAccountForm() {
  const { staff } = useAdminAuth();
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [duplicate, setDuplicate] = useState<{ text: string; waitingId?: string } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<(InviteResult & { company: { id: string; name: string }; firstAdmin: { name: string; email: string } }) | null>(null);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => {
    setF((s) => ({ ...s, [k]: e.target.value }));
    // A confirmation is for one name: a new name is checked again.
    if (k === 'name') {
      setDuplicate(null);
      setConfirmed(false);
    }
  };

  if (staff && staff.role !== 'PLATFORM_ADMIN')
    return (
      <Card className="p-6">
        <p className="text-sm">Only a platform admin can onboard a company. Your role is read-only.</p>
      </Card>
    );

  if (done)
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={`${done.company.name} is set up`} subtitle={`${done.firstAdmin.name} (${done.firstAdmin.email}) has been invited as ${FIRST_ADMIN_ROLE_LABELS[f.type as CompanyType].toLowerCase()}.`} />
        <Card className="flex flex-col gap-4 p-5" data-testid="create-success">
          <InviteLink invite={done} who={done.firstAdmin.name} />
          <div className="flex gap-2.5">
            <Link href={`/admin/accounts/${done.company.id}`}>
              <Button>Open the account</Button>
            </Link>
            <Link href="/admin/accounts">
              <Button variant="secondary">Back to accounts</Button>
            </Link>
          </div>
        </Card>
      </div>
    );

  const submit = async () => {
    const e: Record<string, string> = {};
    const gstin = f.gstin.trim().toUpperCase();
    const pan = f.pan.trim().toUpperCase();
    if (!f.name.trim()) e.name = 'Enter the company name.';
    if (!gstin) e.gstin = 'Enter the GSTIN.';
    else if (!GSTIN_RE.test(gstin)) e.gstin = 'Enter a 15-character GSTIN, e.g. 33AABCK1234F1Z5.';
    if (pan && !PAN_RE.test(pan)) e.pan = 'Enter a 10-character PAN, e.g. AABCK1234F.';
    if (!f.adminName.trim()) e.adminName = 'Enter the admin name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.adminEmail.trim())) e.adminEmail = 'Enter a valid email, like name@company.com.';
    if (f.type === 'SHIPPER' && !f.approvalLimit.trim()) e.approvalLimit = 'Set how much this person can approve in one decision.';
    if (duplicate && !confirmed) e.confirm = 'Tick the box to say this is a different company.';
    setErrors(e);
    setFormError('');
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await adminApi<NonNullable<typeof done>>('/companies', {
        method: 'POST',
        json: { ...f, gstin, pan, approvalLimit: f.type === 'SHIPPER' ? f.approvalLimit.replace(/,/g, '') : undefined, confirmDuplicateName: confirmed },
      });
      setDone(r);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields.duplicateName) setDuplicate({ text: fields.duplicateName, waitingId: fields.waitingCompanyId });
      setErrors(fields);
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Onboard a company" subtitle="Create the company and invite its first admin. They set their own password from a one-time link." />
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          void submit();
        }}
        noValidate
        className="flex max-w-3xl flex-col gap-5"
      >
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-base font-bold">Company</h2>
          <SelectField label="Type" value={f.type} onChange={set('type')} data-testid="f-type">
            <option value="SHIPPER">Shipper (books and awards loads)</option>
            <option value="CARRIER">Carrier (quotes, runs trucks, bills)</option>
          </SelectField>
          <TextField label="Company name" required value={f.name} onChange={set('name')} error={errors.name} data-testid="f-name" />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="GSTIN" required value={f.gstin} onChange={set('gstin')} error={errors.gstin} placeholder="33AABCK1234F1Z5" data-testid="f-gstin" />
            <TextField label="PAN" optional value={f.pan} onChange={set('pan')} error={errors.pan} placeholder="AABCK1234F" data-testid="f-pan" />
          </div>
          <TextField label="Registered address, with city" optional value={f.address} onChange={set('address')} error={errors.address} />
          <TextField label="Contact mobile" optional inputMode="tel" value={f.phone} onChange={set('phone')} error={errors.phone} />
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-base font-bold">First admin ({FIRST_ADMIN_ROLE_LABELS[f.type as CompanyType]})</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Name" required value={f.adminName} onChange={set('adminName')} error={errors.adminName} data-testid="f-admin-name" />
            <TextField label="Email" required type="email" value={f.adminEmail} onChange={set('adminEmail')} error={errors.adminEmail} data-testid="f-admin-email" />
            <TextField label="Mobile" optional inputMode="tel" value={f.adminPhone} onChange={set('adminPhone')} error={errors.adminPhone} />
            {f.type === 'SHIPPER' && (
              <TextField label="Approval limit (₹)" required inputMode="numeric" value={f.approvalLimit} onChange={set('approvalLimit')} error={errors.approvalLimit} help="The most this person can approve in one decision." data-testid="f-limit" />
            )}
          </div>
        </Card>
        {duplicate && (
          <div role="alert" className="flex flex-col gap-2 rounded-btn bg-tone-danger-bg p-3 text-sm text-tone-danger" data-testid="duplicate-name">
            <p className="font-semibold">{duplicate.text}</p>
            {duplicate.waitingId && (
              <Link href={`/admin/accounts/${duplicate.waitingId}`} className="font-semibold underline" data-testid="open-waiting">
                Open the waiting carrier
              </Link>
            )}
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={confirmed} onChange={(ev) => setConfirmed(ev.target.checked)} data-testid="confirm-duplicate" />
              <span>I have checked: this is a different company. Create it anyway.</span>
            </label>
            {errors.confirm && <p className="font-semibold">{errors.confirm}</p>}
          </div>
        )}
        {formError && !Object.keys(errors).length && (
          <p role="alert" className="text-sm font-semibold text-tone-danger">
            {formError}
          </p>
        )}
        <div className="flex gap-2.5">
          <Button type="submit" loading={busy} data-testid="create-submit">
            Create and invite
          </Button>
          <Link href="/admin/accounts">
            <Button variant="secondary">Cancel</Button>
          </Link>
        </div>
      </form>
    </div>
  );
}
