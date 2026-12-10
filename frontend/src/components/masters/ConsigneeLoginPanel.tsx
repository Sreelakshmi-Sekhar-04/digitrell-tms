'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { UserInviteReady } from '@/components/masters/UserInviteReady';
import { LOGIN_STATE_LABEL } from '@/constants/consignee.constants';

/**
 * Login to the consignee or driver app, managed from the master record: give it (an invite link to send once),
 * or revoke it (sessions end at once). Used for consignees (shipper) and drivers (carrier).
 */
export function PortalLoginPanel({
  base,
  name,
  defaultEmail,
  login,
  enabled,
  canManage,
  onChanged,
  who,
}: {
  base: string;
  name: string;
  defaultEmail: string | null;
  login: { email: string | null; state: 'ACTIVE' | 'INVITED' | 'REVOKED'; invitePath: string | null } | null;
  enabled: boolean;
  canManage: boolean;
  onChanged: () => void;
  who: 'consignee' | 'driver';
}) {
  const toast = useToast();
  const [email, setEmail] = useState(login?.email ?? defaultEmail ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<string | null>(null);
  const live = enabled && login && login.state !== 'REVOKED';

  const give = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ invitePath: string | null }>(`${base}/login`, { method: 'POST', json: { email } });
      if (r.invitePath) setInvite(`${window.location.origin}${r.invitePath}`);
      toast({ tone: 'success', title: `Login given to ${name}.` });
      onChanged();
    } catch (err) {
      const f = formErrors(err);
      setError(f.fields.email ?? f.message);
    } finally {
      setBusy(false);
    }
  };
  const revoke = async () => {
    setBusy(true);
    try {
      await api(`${base}/login/revoke`, { method: 'POST' });
      setInvite(null);
      toast({ tone: 'success', title: `${name} can no longer sign in.` });
      onChanged();
    } catch (err) {
      setError(formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={`${who === 'driver' ? 'Driver' : 'Consignee'} app login`} className="mt-2 flex flex-col gap-3 rounded-xl border border-line p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{who === 'driver' ? 'Driver app login' : 'Consignee app login'}</h3>
        {login && <Chip tone={live ? (login.state === 'ACTIVE' ? 'success' : 'action') : 'neutral'}>{live ? LOGIN_STATE_LABEL[login.state] : 'No active login'}</Chip>}
      </div>
      <p className="text-xs text-ink-muted">
        {who === 'driver'
          ? 'The driver sees only trips assigned to them, without rates. Revoking ends their access at once.'
          : 'The consignee sees only shipments addressed to them, without rates or internal notes. Revoking ends their access at once.'}
      </p>
      {invite && <UserInviteReady invite={{ name, url: invite }} />}
      {!invite && live && login?.invitePath && (
        <UserInviteReady invite={{ name, url: `${typeof window !== 'undefined' ? window.location.origin : ''}${login.invitePath}` }} />
      )}
      {canManage ? (
        live ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">Signs in as <strong>{login?.email}</strong></span>
            <Button variant="danger" size="sm" loading={busy} onClick={revoke}>
              Revoke login
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <TextField label="Sign-in email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
            </div>
            <Button size="sm" loading={busy} onClick={give}>
              Give login
            </Button>
          </div>
        )
      ) : (
        <p className="text-xs text-ink-muted">Only your {who === 'driver' ? 'owner or traffic manager' : 'logistics head'} can give or revoke logins.</p>
      )}
      {error && live && <p role="alert" className="text-xs font-semibold text-tone-danger">{error}</p>}
    </section>
  );
}

export function ConsigneeLoginPanel({
  consignee,
  canManage,
  onChanged,
}: {
  consignee: import('@/types/consignee.types').Consignee;
  canManage: boolean;
  onChanged: () => void;
}) {
  return (
    <PortalLoginPanel
      base={`/consignees/${consignee.id}`}
      name={consignee.contactName ?? consignee.name}
      defaultEmail={consignee.email}
      login={consignee.login}
      enabled={consignee.loginEnabled}
      canManage={canManage}
      onChanged={onChanged}
      who="consignee"
    />
  );
}
