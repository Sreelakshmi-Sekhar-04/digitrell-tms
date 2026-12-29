'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { ADMIN_ROLE_LABELS, USER_STATUS_UI } from '@/constants/admin.constants';
import { adminApi, ago, errorText, fieldErrors } from '@/utils/admin.utils';
import type { InviteResult, PlatformRole, StaffRow } from '@/types/admin.types';
import { useAdminAuth } from '../AdminAuth';
import { InviteLink } from '../accounts/InviteLink';
import { ReasonDialog } from '../ReasonDialog';

type Kind = 'invite' | 'role' | 'deactivate' | 'reactivate' | 'unlock' | 'resend-invite';
type Act = { kind: 'invite' } | { kind: Exclude<Kind, 'invite'>; s: StaffRow };
const LABEL: Record<Kind, string> = { invite: 'Invite', role: 'Change role', deactivate: 'Switch off', reactivate: 'Reactivate', unlock: 'Unlock', 'resend-invite': 'Resend invite' };

/** DigitRell staff list (platform admins only): invite, change role, switch off, unlock. Staff set their own password from the invite link. */
export function StaffPage() {
  const { staff } = useAdminAuth();
  const toast = useToast();
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [error, setError] = useState('');
  const [act, setAct] = useState<Act | null>(null);
  const [f, setF] = useState<{ email: string; name: string; role: PlatformRole }>({ email: '', name: '', role: 'SUPPORT' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<{ r: InviteResult; who: string } | null>(null);
  const isAdmin = staff?.role === 'PLATFORM_ADMIN';

  const load = useCallback(async () => {
    try {
      setRows((await adminApi<{ staff: StaffRow[] }>('/staff')).staff);
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    if (isAdmin) void load();
  }, [load, isAdmin]);

  if (staff && !isAdmin)
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Staff" />
        <Card>
          <EmptyState title="Platform admins only">Ask a platform admin to manage staff.</EmptyState>
        </Card>
      </div>
    );

  const open = (a: Act) => {
    setErrs({});
    if (a.kind === 'role') setF((x) => ({ ...x, role: a.s.role === 'SUPPORT' ? 'PLATFORM_ADMIN' : 'SUPPORT' }));
    else if (a.kind === 'invite') setF({ email: '', name: '', role: 'SUPPORT' });
    setAct(a);
  };

  const submit = async (reason: string) => {
    if (!act) return;
    try {
      let r: Partial<InviteResult> = {};
      if (act.kind === 'invite') r = await adminApi('/staff', { method: 'POST', json: { ...f, reason } });
      else if (act.kind === 'role') await adminApi(`/staff/${act.s.id}/role`, { method: 'POST', json: { role: f.role, reason } });
      else r = await adminApi(`/staff/${act.s.id}/${act.kind}`, { method: 'POST', json: { reason } });
      toast({ tone: 'success', title: 'Done.' });
      if (act.kind === 'invite' || act.kind === 'resend-invite') setSent({ r: { inviteUrl: r.inviteUrl ?? null, invitePath: r.invitePath ?? null }, who: act.kind === 'invite' ? f.name : act.s.name });
      setAct(null);
      await load();
    } catch (e) {
      setErrs(fieldErrors(e));
      return Object.keys(fieldErrors(e)).length ? 'Please fix the highlighted fields.' : errorText(e);
    }
  };

  const actions = (s: StaffRow): Act[] => {
    if (s.status === 'INACTIVE') return [{ kind: 'reactivate', s }];
    return [
      ...(s.status === 'INVITED' ? [{ kind: 'resend-invite', s } as Act] : []),
      ...(s.locked ? [{ kind: 'unlock', s } as Act] : []),
      { kind: 'role', s },
      ...(s.id === staff?.id ? [] : [{ kind: 'deactivate', s } as Act]),
    ];
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Staff"
        subtitle="DigitRell staff. Nobody can set another person's password: new staff open their invite link and choose their own (12+ characters)."
        actions={
          <Button size="sm" onClick={() => open({ kind: 'invite' })} data-testid="staff-invite">
            Invite staff
          </Button>
        }
      />
      {error && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {error}
        </p>
      )}
      {sent && <InviteLink invite={sent.r} who={sent.who} />}
      {!rows && !error && <Skeleton lines={4} />}
      {rows && (
        <Card className="overflow-x-auto p-5">
          <table className="w-full min-w-[720px] text-left text-sm" data-testid="staff-table">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                {['Name', 'Email', 'Role', 'Status', 'Last sign-in', ''].map((h) => (
                  <th key={h} className="px-3 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0" data-testid="staff-row">
                  <td className="px-3 py-2.5 font-semibold">
                    {s.name}
                    {s.id === staff?.id && <span className="ml-2 text-xs text-ink-muted">(you)</span>}
                  </td>
                  <td className="px-3 py-2.5">{s.email}</td>
                  <td className="px-3 py-2.5">{ADMIN_ROLE_LABELS[s.role]}</td>
                  <td className="px-3 py-2.5">
                    <Chip tone={USER_STATUS_UI[s.status].tone}>{USER_STATUS_UI[s.status].label}</Chip>
                    {s.locked && <span className="ml-2 text-xs text-ink-muted">locked</span>}
                  </td>
                  <td className="px-3 py-2.5 text-ink-muted">{ago(s.lastLoginAt)}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap justify-end gap-2">
                      {actions(s).map((a) => (
                        <Button key={a.kind} size="sm" variant="secondary" onClick={() => open(a)} data-testid={`staff-${a.kind}`}>
                          {LABEL[a.kind]}
                        </Button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <ReasonDialog
        open={!!act}
        title={act ? (act.kind === 'invite' ? 'Invite a staff member' : `${LABEL[act.kind]}: ${act.s.name}`) : ''}
        intro={act?.kind === 'deactivate' ? 'They are signed out now and cannot sign in until reactivated.' : undefined}
        confirmLabel={act ? LABEL[act.kind] : ''}
        onClose={() => setAct(null)}
        onConfirm={submit}
      >
        {act?.kind === 'invite' && (
          <>
            <TextField label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={errs.name} data-testid="staff-name" />
            <TextField label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} error={errs.email} data-testid="staff-email" />
          </>
        )}
        {(act?.kind === 'invite' || act?.kind === 'role') && (
          <SelectField label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as PlatformRole })} error={errs.role} data-testid="staff-role">
            <option value="SUPPORT">{ADMIN_ROLE_LABELS.SUPPORT}</option>
            <option value="PLATFORM_ADMIN">{ADMIN_ROLE_LABELS.PLATFORM_ADMIN}</option>
          </SelectField>
        )}
      </ReasonDialog>
    </div>
  );
}
