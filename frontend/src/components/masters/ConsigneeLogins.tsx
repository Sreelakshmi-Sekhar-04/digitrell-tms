'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { LOGIN_STATUS_UI } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { FormError } from '@/hooks/useDrawerForm';
import { UserInviteReady } from '@/components/masters/UserInviteReady';
import type { ConsigneeFull, ConsigneeLogin } from '@/types/master.types';

/** Portal logins of one consignee: who can sign in, give access (shows the invite link) and remove it. */
export function ConsigneeLogins({ consigneeId, canManage, onChanged }: { consigneeId: string; canManage: boolean; onChanged: () => void }) {
  const detail = useApi<{ consignee: ConsigneeFull }>(`/consignees/${consigneeId}`);
  const toast = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<{ name: string; url: string } | null>(null);

  const link = (l: { name: string; invitePath: string | null }) =>
    l.invitePath ? setInvite({ name: l.name, url: `${window.location.origin}${l.invitePath}` }) : setInvite(null);

  const give = async () => {
    setBusy(true);
    setError('');
    setErrors({});
    try {
      const { access } = await api<{ access: ConsigneeLogin }>(`/consignees/${consigneeId}/access`, {
        method: 'POST',
        json: { email, name },
      });
      toast({ tone: 'success', title: `${access.name} can now sign in once they use the link.` });
      link(access);
      setName('');
      setEmail('');
      detail.reload();
      onChanged();
    } catch (err) {
      const f = formErrors(err);
      setErrors(f.fields);
      setError(f.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (l: ConsigneeLogin) => {
    setBusy(true);
    try {
      await api(`/consignees/${consigneeId}/access/${l.userId}`, { method: 'DELETE' });
      toast({ tone: 'success', title: `${l.name} no longer has access.` });
      setInvite(null);
      detail.reload();
      onChanged();
    } catch (err) {
      setError(formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };

  const logins = detail.data?.consignee.logins ?? [];
  return (
    <section aria-label="Portal logins" className="flex flex-col gap-3 border-t border-line-faint pt-4">
      <h3 className="text-sm font-semibold">Portal logins</h3>
      <p className="text-xs text-ink-muted">People who can sign in to the consignee portal to see and confirm their deliveries.</p>
      {detail.loading && !detail.data ? (
        <Skeleton lines={2} />
      ) : logins.length === 0 ? (
        <p className="text-sm text-ink-muted">No one has portal access yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {logins.map((l) => {
            const ui = LOGIN_STATUS_UI[l.status] ?? LOGIN_STATUS_UI.NONE;
            return (
              <li key={l.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-faint px-3 py-2 text-sm">
                <span>
                  <span className="font-semibold">{l.name}</span> <span className="text-ink-muted">{l.email}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                  {canManage && l.status === 'INVITED' && l.invitePath && (
                    <Button size="sm" variant="ghost" onClick={() => link(l)}>
                      Show link
                    </Button>
                  )}
                  {canManage && (
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => remove(l)} aria-label={`Remove access for ${l.name}`}>
                      Remove access
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {invite && <UserInviteReady invite={invite} />}
      {canManage ? (
        <div className="flex flex-col gap-3 rounded-xl bg-brand-soft p-3.5">
          <FormError message={error} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField label="Login name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} autoComplete="off" />
            <TextField label="Login email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} autoComplete="off" />
          </div>
          <Button variant="secondary" className="self-start" loading={busy} onClick={give}>
            Give portal access
          </Button>
        </div>
      ) : (
        <p className="text-xs text-ink-muted">Only the logistics head or an approver can give or remove portal access.</p>
      )}
    </section>
  );
}
