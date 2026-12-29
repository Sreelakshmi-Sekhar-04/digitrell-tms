'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors, useApi } from '@/hooks/useApi';
import { prettyPhone, rupees } from '@/utils/format.utils';
import { roleLabel, userToForm } from '@/utils/master.utils';
import { EMPTY_USER_FORM, LANGUAGE_LABELS, ROLES_WITH_LIMIT } from '@/constants/master.constants';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { fromRupeeInput } from '@/components/ui/Choice';
import { useToast } from '@/components/ui/Toast';
import { DataTable, nowrap, td, useTableView } from '@/components/masters/Table';
import { MasterToolbar, NoMatch } from '@/components/masters/MasterToolbar';
import { UserStatusChip } from '@/components/masters/UserStatusChip';
import { UserInviteReady } from '@/components/masters/UserInviteReady';
import { UserFormFields } from '@/components/masters/UserFormFields';
import type { TeamUser, UserForm } from '@/types/master.types';

export function UsersTab({ canManage, addSignal }: { canManage: boolean; addSignal: number }) {
  const { user: me } = useAuth();
  const list = useApi<{ users: TeamUser[] }>('/users');
  const toast = useToast();
  const [editing, setEditing] = useState<TeamUser | 'new' | null>(null);
  const [form, setForm] = useState<UserForm>(EMPTY_USER_FORM);
  const [initial, setInitial] = useState<UserForm>(EMPTY_USER_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<{ name: string; url: string } | null>(null);

  const myLimit = list.data?.users.find((u) => u.id === me?.id)?.approvalLimit ?? null;

  const view = useTableView(list.data?.users ?? [], {
    search: (u) => [u.name, roleLabel(u.role), u.phone, u.email].filter(Boolean).join(' '),
    sorts: { name: (u) => u.name, role: (u) => roleLabel(u.role), limit: (u) => u.approvalLimit },
  });

  const open = (u: TeamUser | 'new') => {
    const f = u === 'new' ? EMPTY_USER_FORM : userToForm(u);
    setForm(f);
    setInitial(f);
    setErrors({});
    setFormError('');
    setInvite(null);
    setEditing(u);
  };
  useEffect(() => {
    if (addSignal > 0 && canManage) open('new');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSignal]);

  const set = (k: keyof UserForm, v: string) => {
    setForm((f) => ({ ...f, [k]: v, ...(k === 'role' && !ROLES_WITH_LIMIT.includes(v) ? { approvalLimit: '' } : {}) }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const showInvite = (name: string, path: string) => setInvite({ name, url: `${window.location.origin}${path}` });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    const body = {
      ...form,
      email: form.email || null,
      approvalLimit: ROLES_WITH_LIMIT.includes(form.role) ? fromRupeeInput(form.approvalLimit) : null,
    };
    try {
      if (editing === 'new') {
        const res = await api<{ user: TeamUser; invitePath: string }>('/users', { method: 'POST', json: body });
        showInvite(res.user.name, res.invitePath);
        setInitial(form);
      } else {
        await api(`/users/${(editing as TeamUser).id}`, { method: 'PATCH', json: body });
        toast({ tone: 'success', title: 'Changes saved.' });
        setEditing(null);
      }
      list.reload();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(fields);
      setFormError(message);
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (u: TeamUser) => {
    setBusy(true);
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', json: { isActive: !u.isActive } });
      toast({
        tone: 'success',
        title: u.isActive ? `${u.name} deactivated.` : `${u.name} reactivated.`,
        text: u.isActive ? 'They are signed out and get no more messages.' : '',
      });
      setEditing(null);
      list.reload();
    } catch (err) {
      setFormError(formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };

  const newLink = async (u: TeamUser) => {
    setBusy(true);
    try {
      const res = await api<{ invitePath: string }>(`/users/${u.id}/invite`, { method: 'POST' });
      showInvite(u.name, res.invitePath);
    } catch (err) {
      setFormError(formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };

  if (list.loading && !list.data)
    return (
      <div className="p-5">
        <Skeleton />
      </div>
    );
  if (list.error)
    return (
      <EmptyState
        title="Couldn't load users"
        action={
          <Button variant="secondary" onClick={list.reload}>
            Try again
          </Button>
        }
      >
        {list.error}
      </EmptyState>
    );
  const rows = list.data?.users ?? [];
  const current = editing && editing !== 'new' ? editing : null;
  const needsLimit = ROLES_WITH_LIMIT.includes(form.role);

  return (
    <>
      <MasterToolbar noun="users" view={view} total={rows.length} />
      <DataTable
        label="Users and roles"
        cards="compact"
        sort={view.sort}
        dir={view.dir}
        onSort={view.onSort}
        headers={[
          { label: 'Name', sort: 'name' },
          { label: 'Role', sort: 'role' },
          'Mobile and email',
          { label: 'Approves up to', sort: 'limit' },
          'Language',
          'Status',
          { label: 'Actions', srOnly: true },
        ]}
      >
        {view.rows.map((u) => (
          <tr key={u.id} className={u.isActive ? '' : 'text-ink-muted'}>
            <td data-slot="title" className={`${td} font-semibold`}>
              {u.name}
              {u.id === me?.id && <span className="ml-1.5 text-xs font-normal text-ink-muted">(you)</span>}
            </td>
            <td data-slot="fact" data-label="Role" className={td}>{roleLabel(u.role)}</td>
            <td data-slot="fact" data-label="Mobile and email" className={td}>
              <div>{prettyPhone(u.phone)}</div>
              <div className="text-xs text-ink-muted">{u.email ?? 'No web login'}</div>
            </td>
            <td data-slot="fact" data-label="Approves up to" className={`${td} tabular`}>{u.approvalLimit ? rupees(u.approvalLimit) : 'Cannot approve'}</td>
            <td data-slot="fact" data-label="Language" className={td}>{LANGUAGE_LABELS[u.language] ?? u.language}</td>
            <td data-slot="status" data-label="Status" className={td}>
              <UserStatusChip u={u} />
            </td>
            <td data-slot="actions" className={`${td} text-right`}>
              {canManage && (
                <Button size="sm" variant="ghost" onClick={() => open(u)} aria-label={`Edit ${u.name}`}>
                  Edit
                </Button>
              )}
            </td>
          </tr>
        ))}
      </DataTable>
      {view.rows.length === 0 && <NoMatch noun="users" q={view.q} />}

      <Drawer
        open={editing !== null}
        title={invite ? 'Invite ready' : editing === 'new' ? 'Invite a colleague' : `Edit ${current?.name ?? ''}`}
        subtitle={invite ? undefined : 'Only the logistics head can add people or change roles.'}
        dirty={!invite && JSON.stringify(form) !== JSON.stringify(initial)}
        onClose={() => setEditing(null)}
        onSubmit={save}
        footer={
          invite ? (
            <Button onClick={() => setEditing(null)}>Done</Button>
          ) : (
            <>
              <Button type="submit" loading={busy}>
                {editing === 'new' ? 'Create invite' : 'Save changes'}
              </Button>
              {current && current.id !== me?.id && (
                <Button
                  variant={current.isActive ? 'danger' : 'secondary'}
                  disabled={busy}
                  onClick={() => toggleActive(current)}
                >
                  {current.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
              )}
              {current?.status === 'INVITED' && (
                <Button variant="secondary" disabled={busy} onClick={() => newLink(current)}>
                  New invite link
                </Button>
              )}
            </>
          )
        }
      >
        {invite ? (
          <UserInviteReady invite={invite} />
        ) : (
          <UserFormFields
            form={form}
            errors={errors}
            formError={formError}
            set={set}
            isNew={editing === 'new'}
            editingSelf={current?.id === me?.id}
            needsLimit={needsLimit}
            myLimit={myLimit}
            me={me}
          />
        )}
      </Drawer>
    </>
  );
}
