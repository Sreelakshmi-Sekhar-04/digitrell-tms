'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { GSTIN_RE, PAN_RE, adminApi, errorText, fieldErrors } from '@/utils/admin.utils';
import type { CompanyDetail, SeriesView } from '@/types/admin.types';

interface TabProps {
  data: CompanyDetail;
  canWrite: boolean;
  reload: () => Promise<void>;
}

export function SetupTab({ data, canWrite, reload }: TabProps) {
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="chk">
        <h2 id="chk" className="mb-3 text-base font-bold">
          Setup checklist ({data.checklist.done} of {data.checklist.total})
        </h2>
        <ul className="flex flex-col gap-2" data-testid="checklist">
          {data.checklist.items.map((i) => (
            <li key={i.key} className="flex items-center gap-2.5 text-sm" data-done={i.done}>
              <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${i.done ? 'bg-tone-success-bg text-tone-success' : 'bg-tone-neutral-bg text-ink-muted'}`}>
                {i.done ? '✓' : ''}
              </span>
              <span className={i.done ? '' : 'font-semibold'}>{i.label}</span>
              <span className="sr-only">{i.done ? 'done' : 'not done yet'}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-ink-muted">Worked out from what exists; the company is Live when every step is done. Policies are set by the company itself.</p>
      </section>
      <ProfileForm data={data} canWrite={canWrite} reload={reload} />
      {data.series && (
        <section className="grid gap-6 lg:grid-cols-2">
          <SeriesForm kind="lr-series" title="LR number series" series={data.series.lr} id={data.company.id} canWrite={canWrite} reload={reload} />
          <SeriesForm kind="invoice-series" title="Invoice number series" series={data.series.invoice} id={data.company.id} canWrite={canWrite} reload={reload} />
        </section>
      )}
    </div>
  );
}

function ProfileForm({ data, canWrite, reload }: TabProps) {
  const c = data.company;
  const toast = useToast();
  const [f, setF] = useState({ name: c.name, gstin: c.gstin ?? '', pan: c.pan ?? '', address: c.address ?? '', phone: c.phone ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = async () => {
    const e: Record<string, string> = {};
    const gstin = f.gstin.trim().toUpperCase();
    const pan = f.pan.trim().toUpperCase();
    if (!f.name.trim()) e.name = 'Enter the company name.';
    if (!GSTIN_RE.test(gstin)) e.gstin = 'Enter a 15-character GSTIN, e.g. 33AABCK1234F1Z5.';
    if (pan && !PAN_RE.test(pan)) e.pan = 'Enter a 10-character PAN, e.g. AABCK1234F.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await adminApi(`/companies/${c.id}`, { method: 'PATCH', json: { ...f, gstin, pan } });
      toast({ tone: 'success', title: 'Profile saved.' });
      await reload();
    } catch (err) {
      setErrors({ ...fieldErrors(err), ...(Object.keys(fieldErrors(err)).length ? {} : { form: errorText(err) }) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      aria-label="Company profile"
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        void save();
      }}
      className="flex max-w-2xl flex-col gap-4"
    >
      <h2 className="text-base font-bold">Company profile</h2>
      <fieldset disabled={!canWrite} className="flex flex-col gap-4">
        <TextField label="Company name" value={f.name} onChange={set('name')} error={errors.name} data-testid="p-name" />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="GSTIN" value={f.gstin} onChange={set('gstin')} error={errors.gstin} data-testid="p-gstin" />
          <TextField label="PAN" optional value={f.pan} onChange={set('pan')} error={errors.pan} />
        </div>
        <TextField label="Registered address, with city" optional value={f.address} onChange={set('address')} error={errors.address} />
        <TextField label="Contact mobile" optional value={f.phone} onChange={set('phone')} error={errors.phone} />
      </fieldset>
      {errors.form && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {errors.form}
        </p>
      )}
      {canWrite ? (
        <div>
          <Button type="submit" loading={busy} data-testid="profile-save">
            Save profile
          </Button>
        </div>
      ) : (
        <p className="text-xs text-ink-muted">Support staff can look but not change.</p>
      )}
    </form>
  );
}

function SeriesForm({ kind, title, series, id, canWrite, reload }: { kind: 'lr-series' | 'invoice-series'; title: string; series: SeriesView | null; id: string; canWrite: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const [prefix, setPrefix] = useState(series?.prefix ?? '');
  const [next, setNext] = useState(String(series?.nextNumber ?? 1));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await adminApi(`/companies/${id}/${kind}`, { method: 'PUT', json: { prefix, nextNumber: next } });
      toast({ tone: 'success', title: `${title} saved.` });
      await reload();
    } catch (err) {
      const f = fieldErrors(err);
      setErrors(Object.keys(f).length ? f : { form: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      aria-label={title}
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        void save();
      }}
      className="flex flex-col gap-3"
      data-testid={kind}
    >
      <h2 className="text-base font-bold">{title}</h2>
      {series ? (
        <p className="text-sm text-ink-muted">
          Next: <b className="text-ink">{series.preview}</b>. {series.issued} issued so far{series.locked ? '; the prefix is locked.' : '.'}
        </p>
      ) : (
        <p className="text-sm text-ink-muted">Not set yet.</p>
      )}
      <fieldset disabled={!canWrite} className="grid gap-3 sm:grid-cols-2">
        <TextField label="Prefix" value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} error={errors.prefix} disabled={!!series?.locked} data-testid={`${kind}-prefix`} />
        <TextField label="Next number" inputMode="numeric" value={next} onChange={(e) => setNext(e.target.value)} error={errors.nextNumber} help="Can only go up. Numbers are never reused." data-testid={`${kind}-next`} />
      </fieldset>
      {errors.form && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {errors.form}
        </p>
      )}
      {canWrite && (
        <div>
          <Button type="submit" size="sm" loading={busy} data-testid={`${kind}-save`}>
            Save series
          </Button>
        </div>
      )}
    </form>
  );
}
