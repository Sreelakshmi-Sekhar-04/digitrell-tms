'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { ROLE_LABELS, USER_STATUS_UI } from '@/constants/admin.constants';
import { adminApi, errorText } from '@/utils/admin.utils';
import type { PersonActionResult, PersonRow } from '@/types/admin.types';
import { useAdminAuth } from '../AdminAuth';
import { InviteLink } from '../accounts/InviteLink';
import { ReasonDialog } from '../ReasonDialog';

type Action = 'resend-invite' | 'reset-link' | 'unlock' | 'deactivate' | 'reactivate';
const ACTION_UI: Record<Action, { label: string; title: string; intro: string; done: string }> = {
  'resend-invite': { label: 'Resend invite', title: 'Resend invite', intro: 'The old link stops working and a new one is made for this person.', done: 'New invite created.' },
  'reset-link': { label: 'Send reset link', title: 'Send a set-password link', intro: 'Their sessions end now. The link goes to their own email; you never see or set a password.', done: 'Reset link created.' },
  unlock: { label: 'Unlock', title: 'Unlock sign-in', intro: 'Clears the failed sign-in attempts so they can try again.', done: 'Sign-in unlocked.' },
  deactivate: { label: 'Deactivate', title: 'Deactivate this person', intro: 'They are signed out and cannot sign in until reactivated.', done: 'Deactivated.' },
  reactivate: { label: 'Reactivate', title: 'Reactivate this person', intro: 'They can sign in again with their own password.', done: 'Reactivated.' },
};
const actionsFor = (p: PersonRow): Action[] => {
  if (!p.canAct) return p.kind === 'DRIVER' ? ['unlock'] : [];
  if (p.status === 'INACTIVE') return ['reactivate'];
  if (p.status === 'INVITED') return ['resend-invite', 'deactivate'];
  return ['reset-link', 'unlock', 'deactivate'];
};

/** Find a person across companies (phones masked, full number to match one). Platform admins act with a reason; support staff only look. */
export function PeopleSearch() {
  const { staff } = useAdminAuth();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ person: PersonRow; action: Action } | null>(null);
  const [sent, setSent] = useState<{ r: PersonActionResult; who: string } | null>(null);
  const canWrite = staff?.role === 'PLATFORM_ADMIN';

  const search = async () => {
    setBusy(true);
    setError('');
    try {
      setRows((await adminApi<{ people: PersonRow[] }>(`/people?q=${encodeURIComponent(q.trim())}`)).people);
    } catch (e) {
      setRows(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const act = async (reason: string) => {
    if (!pending) return;
    try {
      const r = await adminApi<PersonActionResult>(`/people/${pending.person.id}/${pending.action}`, { method: 'POST', json: { reason } });
      toast({ tone: 'success', title: ACTION_UI[pending.action].done });
      if (pending.action === 'resend-invite' || pending.action === 'reset-link') setSent({ r, who: pending.person.name });
      setPending(null);
      await search();
    } catch (e) {
      return errorText(e);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="People" subtitle="Find a person on any company by name, email or full mobile number." />
      <Card className="flex flex-col gap-4 p-5">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <div className="min-w-[240px] flex-1">
            <TextField label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or full mobile number" data-testid="people-q" />
          </div>
          <Button type="submit" loading={busy} disabled={q.trim().length < 3} data-testid="people-search">
            Search
          </Button>
        </form>
        {error && (
          <p role="alert" className="text-sm font-semibold text-tone-danger">
            {error}
          </p>
        )}
        {sent && <InviteLink invite={sent.r} who={sent.who} />}
        {rows && rows.length === 0 && <EmptyState title="Nobody found">Mobile numbers match only when typed in full.</EmptyState>}
        {rows && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm" data-testid="people-table">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  {['Name', 'Company', 'Role', 'Email', 'Mobile', 'Status', ''].map((h) => (
                    <th key={h} className="px-3 py-2.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={`${p.kind}-${p.id}`} className="border-b border-line align-top last:border-0" data-testid="people-row">
                    <td className="px-3 py-2.5 font-semibold">{p.name}</td>
                    <td className="px-3 py-2.5">
                      {p.company ? (
                        <Link href={`/admin/accounts/${p.company.id}`} className="font-semibold text-brand-dark hover:underline">
                          {p.company.name}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5">{p.kind === 'DRIVER' || p.kind === 'DRIVER_NO_LOGIN' ? 'Driver' : (ROLE_LABELS[p.role] ?? p.role)}</td>
                    <td className="px-3 py-2.5">{p.email ?? '—'}</td>
                    <td className="px-3 py-2.5 text-ink-muted" data-testid="people-phone">
                      {p.phone ?? '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      {p.status === 'NO_LOGIN' ? <span className="text-xs text-ink-muted">No app login</span> : <Chip tone={USER_STATUS_UI[p.status].tone}>{USER_STATUS_UI[p.status].label}</Chip>}
                      {p.inviteExpired && <span className="ml-2 text-xs text-ink-muted">link expired</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {canWrite && (
                        <div className="flex flex-wrap justify-end gap-2">
                          {actionsFor(p).map((a) => (
                            <Button key={a} size="sm" variant="secondary" onClick={() => setPending({ person: p, action: a })} data-testid={`act-${a}`}>
                              {ACTION_UI[a].label}
                            </Button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!canWrite && <p className="text-xs text-ink-muted">Support staff can look people up but cannot change them. Ask a platform admin.</p>}
      </Card>
      <ReasonDialog
        open={!!pending}
        title={pending ? `${ACTION_UI[pending.action].title}: ${pending.person.name}` : ''}
        intro={pending ? ACTION_UI[pending.action].intro : undefined}
        confirmLabel={pending ? ACTION_UI[pending.action].label : ''}
        onClose={() => setPending(null)}
        onConfirm={act}
      />
    </div>
  );
}
