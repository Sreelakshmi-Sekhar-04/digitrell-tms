'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { SectionLabel } from '@/components/driver/DriverParts';
import { useDriverForm } from '@/hooks/useDriverUpload';
import { POD_ACCEPT, POD_TYPES, RECEIPT_MAX_BYTES, UPI_PATTERN } from '@/constants/driver.constants';
import { changePassword, requestUpi, uploadLicence } from '@/utils/driver.api';
import { licenceNote } from '@/utils/driver.utils';
import { prettyDate, prettyPhone, rupees } from '@/utils/format.utils';
import type { DriverProfile } from '@/types/driver.types';

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-3 border-b border-line-faint py-2 last:border-0">
    <dt className="shrink-0 text-sm text-ink-muted">{label}</dt>
    <dd className="min-w-0 break-words text-right text-sm font-semibold">{children}</dd>
  </div>
);

function UpiCard({ p, onChanged }: { p: DriverProfile; onChanged: () => void }) {
  const toast = useToast();
  const f = useDriverForm();
  const [open, setOpen] = useState(false);
  const [upi, setUpi] = useState('');
  const save = async () => {
    if (!UPI_PATTERN.test(upi.trim())) return f.setFields({ upiId: 'Enter a UPI ID like ramesh@okaxis.' });
    if (await f.submit(() => requestUpi(upi.trim()))) {
      toast({ tone: 'success', title: 'Change requested.', text: 'Your transporter must approve it. Until then your old UPI ID is used.' });
      setOpen(false);
      setUpi('');
      onChanged();
    }
  };
  return (
    <Card className="p-3 lg:p-4" data-testid="upi-card">
      <SectionLabel>UPI ID for advances</SectionLabel>
      <p className="text-base font-semibold">{p.upi.id ?? 'Not added yet'}</p>
      {p.upi.id && <p className="text-xs text-ink-muted">{p.upi.verified ? 'Verified by your transporter' : 'Not verified yet'}</p>}
      {p.upi.pendingId && (
        <p data-testid="upi-pending" className="mt-1 rounded-btn bg-tone-action-bg px-2 py-1.5 text-sm font-semibold text-tone-action">
          {p.upi.pendingId}: waiting for approval
        </p>
      )}
      {open ? (
        <div className="mt-2 flex flex-col gap-2">
          <TextField label="New UPI ID" value={upi} onChange={(e) => setUpi(e.target.value)} error={f.fields.upiId} placeholder="name@okaxis" autoCapitalize="none" />
          {f.message && <p role="alert" className="text-sm font-semibold text-tone-danger">{f.message}</p>}
          <div className="flex gap-2">
            <Button loading={f.busy} onClick={save}>Ask to change</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" className="mt-2" onClick={() => setOpen(true)}>
          {p.upi.id ? 'Change UPI ID' : 'Add UPI ID'}
        </Button>
      )}
    </Card>
  );
}

function PasswordCard() {
  const toast = useToast();
  const f = useDriverForm();
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const save = async () => {
    if (next !== again) return f.setFields({ again: 'The two new passwords are not the same.' });
    if (await f.submit(() => changePassword(cur, next))) {
      toast({ tone: 'success', title: 'Password changed.', text: 'You stay signed in here. Other phones are signed out.' });
      setOpen(false);
      setCur('');
      setNext('');
      setAgain('');
    }
  };
  return (
    <Card className="p-3 lg:p-4">
      <SectionLabel>Password</SectionLabel>
      {open ? (
        <div className="flex flex-col gap-2">
          <TextField label="Current password" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} error={f.fields.currentPassword} />
          <TextField label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={f.fields.newPassword} help="At least 8 characters with a letter and a number." />
          <TextField label="New password again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} error={f.fields.again} />
          {f.message && <p role="alert" className="text-sm font-semibold text-tone-danger">{f.message}</p>}
          <div className="flex gap-2">
            <Button loading={f.busy} onClick={save}>Change password</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => setOpen(true)} data-testid="change-password">
          Change password
        </Button>
      )}
    </Card>
  );
}

/** The driver's own details, licence warning, UPI (changes wait for the transporter) and password. */
export function ProfileView() {
  const toast = useToast();
  const { data: p, loading, error, reload } = useApi<{ profile: DriverProfile }>('/driver/profile');
  const photo = useRef<HTMLInputElement>(null);
  const up = useDriverForm();
  if (loading && !p) return <Skeleton lines={5} />;
  if (!p)
    return (
      <Card>
        <EmptyState title="Can't load your profile" action={<Button variant="secondary" onClick={reload}>Try again</Button>}>
          <span role="alert">{error}</span>
        </EmptyState>
      </Card>
    );
  const d = p.profile;
  const note = licenceNote(d.licence.state, d.licence.daysLeft);

  const sendPhoto = async (list: FileList | null) => {
    const x = list?.[0];
    if (!x) return;
    if (!POD_TYPES.includes(x.type)) return up.setMessage('Use a photo (JPG, PNG, WebP) or a PDF.');
    if (x.size > RECEIPT_MAX_BYTES) return up.setMessage('That file is over 5 MB. Take a smaller photo.');
    if (await up.submit(() => uploadLicence(x))) {
      toast({ tone: 'success', title: 'Licence photo saved.' });
      reload();
    }
  };

  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      {note && (
        <p
          role="alert"
          data-testid="licence-warning"
          data-state={d.licence.state}
          className={`flex items-start gap-2 rounded-card border px-4 py-3 text-sm font-semibold ${note.tone === 'danger' ? 'border-tone-danger-line bg-tone-danger-bg text-tone-danger' : 'border-tone-action-line bg-tone-action-bg text-attention'}`}
        >
          <span aria-hidden="true">!</span>
          <span>{note.text}</span>
        </p>
      )}
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
        <div className="flex flex-col gap-3">
          <Card className="p-3 lg:p-4">
            <div className="flex items-center gap-3 border-b border-line-faint pb-3">
              <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-lg font-semibold text-white">
                {(d.name || 'D').trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold">{d.name}</p>
                <p className="truncate text-sm text-ink-muted">{d.carrierName}</p>
              </div>
            </div>
            <dl>
              <Row label="Mobile">{prettyPhone(d.phone)}</Row>
              <Row label="Transporter">{d.carrierName}</Row>
              <Row label="Pay per trip">{d.tripAllowance != null ? rupees(d.tripAllowance) : 'Not set yet'}</Row>
            </dl>
          </Card>
        </div>
        <div className="flex flex-col gap-3">
          <Card className="p-3 lg:p-4" data-testid="licence-card">
            <SectionLabel>Driving licence</SectionLabel>
            <dl>
              <Row label="Number">{d.licence.number}</Row>
              <Row label="Class">{d.licence.class}</Row>
              <Row label="Valid to">{d.licence.expiry ? prettyDate(d.licence.expiry) : null}</Row>
            </dl>
        <input ref={photo} type="file" accept={POD_ACCEPT} capture="environment" className="sr-only" tabIndex={-1} onChange={(e) => sendPhoto(e.target.files)} />
        <p className="mt-2 text-xs text-ink-muted">{d.licence.hasPhoto ? 'A photo of your licence is on file.' : 'No licence photo on file.'}</p>
        <Button variant="secondary" className="mt-1" loading={up.busy} onClick={() => photo.current?.click()}>
          {d.licence.hasPhoto ? 'Replace licence photo' : 'Add licence photo'}
        </Button>
        {up.message && <p role="alert" className="mt-1 text-sm font-semibold text-tone-danger">{up.message}</p>}
          </Card>
          <UpiCard p={d} onChanged={reload} />
          <PasswordCard />
        </div>
      </div>
    </div>
  );
}
