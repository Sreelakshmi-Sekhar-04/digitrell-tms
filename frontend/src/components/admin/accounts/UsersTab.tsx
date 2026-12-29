'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { useToast } from '@/components/ui/Toast';
import { ROLE_LABELS, USER_STATUS_UI } from '@/constants/admin.constants';
import { adminApi, errorText } from '@/utils/admin.utils';
import type { CompanyDetail, InviteResult } from '@/types/admin.types';
import { InviteLink } from './InviteLink';

/** The company's people (never passwords or tokens; mobile numbers masked). Staff can resend an invite to someone who has not joined. */
export function UsersTab({ data, canWrite, reload }: { data: CompanyDetail; canWrite: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [sent, setSent] = useState<{ invite: InviteResult; who: string } | null>(null);
  const [error, setError] = useState('');
  const resend = async (id: string, who: string) => {
    setBusy(id);
    setError('');
    try {
      const r = await adminApi<InviteResult>(`/companies/${data.company.id}/resend-invite`, { method: 'POST', json: { userId: id } });
      setSent({ invite: r, who });
      toast({ tone: 'success', title: 'New invite created.', text: 'The old link no longer works.' });
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="flex flex-col gap-4">
      {sent && <InviteLink invite={sent.invite} who={sent.who} />}
      {error && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {error}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm" data-testid="users-table">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              {['Name', 'Role', 'Email', 'Mobile', 'Status', ''].map((h) => (
                <th key={h} className="px-3 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id} className="border-b border-line last:border-0" data-testid="user-row">
                <td className="px-3 py-2.5 font-semibold">{u.name}</td>
                <td className="px-3 py-2.5">{ROLE_LABELS[u.role] ?? u.role}</td>
                <td className="px-3 py-2.5">{u.email ?? '—'}</td>
                <td className="px-3 py-2.5 text-ink-muted">{u.phone ?? '—'}</td>
                <td className="px-3 py-2.5">
                  <Chip tone={USER_STATUS_UI[u.status].tone}>{USER_STATUS_UI[u.status].label}</Chip>
                  {u.inviteExpired && <span className="ml-2 text-xs text-ink-muted">link expired</span>}
                </td>
                <td className="px-3 py-2.5 text-right">
                  {canWrite && u.status === 'INVITED' && (
                    <Button size="sm" variant="secondary" loading={busy === u.id} onClick={() => resend(u.id, u.name)} data-testid="resend-invite">
                      Resend invite
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.counts.drivers > 0 && <p className="text-xs text-ink-muted">{data.counts.drivers} drivers are managed by the carrier itself and are not listed here.</p>}
    </div>
  );
}
