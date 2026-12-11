'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { DRIVER_ACCESS_UI } from '@/constants/carrier.constants';
import type { Driver, DriverAccess } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';

/** Driver app access inside the driver drawer: give (shows the one-time invite link) or remove. */
export function DriverAccessPanel({ driver, onChanged }: { driver: Driver; onChanged: () => void }) {
  const toast = useToast();
  const [access, setAccess] = useState<DriverAccess>(driver.access);
  const [email, setEmail] = useState(driver.email ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ui = DRIVER_ACCESS_UI[access.status];
  const link = access.invitePath ? window.location.origin + access.invitePath : null;

  const run = async (method: 'POST' | 'DELETE', done: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ access: DriverAccess }>(`/carrier/drivers/${driver.id}/access`, {
        method,
        ...(method === 'POST' ? { json: { email: email.trim() } } : {}),
      });
      setAccess(res.access);
      toast({ tone: 'success', title: done });
      onChanged();
    } catch (err) {
      setError(formErrors(err).fields.email ?? formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!);
      toast({ tone: 'success', title: 'Link copied.' });
    } catch {
      toast({ tone: 'info', title: 'Select the link and copy it.' });
    }
  };
  const open = access.status === 'INVITED' || access.status === 'ACTIVE';

  return (
    <section aria-labelledby="driver-app-h" className="flex flex-col gap-3 rounded-xl border border-line p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 id="driver-app-h" className="text-sm font-semibold">
          Driver app
        </h3>
        <Chip tone={ui.tone}>{ui.label}</Chip>
      </div>
      {error && (
        <p role="alert" className="text-xs font-semibold text-tone-danger">
          {error}
        </p>
      )}
      {open && access.email && <p className="text-sm text-ink-muted">Signs in with {access.email}.</p>}
      {link && access.status === 'INVITED' && (
        <>
          <TextField label="Invite link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <Button variant="secondary" className="self-start" onClick={copy}>
            Copy link
          </Button>
        </>
      )}
      {!open && (
        <TextField
          label="Driver's email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          help="The driver uses this email to sign in to the app."
        />
      )}
      {open ? (
        <Button
          variant="danger"
          className="self-start"
          loading={busy}
          onClick={() => run('DELETE', 'App access removed.')}
        >
          Remove app access
        </Button>
      ) : (
        <Button
          className="self-start"
          loading={busy}
          disabled={!email.trim()}
          onClick={() => run('POST', 'App access given.')}
        >
          Give app access
        </Button>
      )}
    </section>
  );
}
