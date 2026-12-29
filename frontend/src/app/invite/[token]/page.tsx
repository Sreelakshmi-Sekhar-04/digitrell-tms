'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { InviteInfo, SessionUser } from '@/types/auth.types';
import { ROLE_OPTIONS } from '@/constants/master.constants';
import { homeFor } from '@/utils/auth.utils';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/components/shell/AuthLayout';
import { Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { Banner } from '@/components/ui/Banner';

export default function AcceptInvitePage({ params }: { params: { token: string } }) {
  const router = useRouter();
  const { adoptSession } = useAuth();
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ invite: InviteInfo }>(`/invites/${params.token}`)
      .then((r) => setInvite(r.invite))
      .catch((err) => setLoadError(err instanceof ApiError ? err.body.message : "Can't open this invite right now."));
  }, [params.token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))
      errs.password = 'Use at least 8 characters with a letter and a number.';
    if (!errs.password && confirm !== password) errs.confirm = "The two passwords don't match.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFormError('');
    try {
      const res = await api<{ token: string; user: SessionUser }>(`/invites/${params.token}`, {
        method: 'POST',
        json: { password },
      });
      adoptSession(res.token, res.user);
      router.replace(homeFor(res.user));
    } catch (err) {
      if (err instanceof ApiError && err.body.fields) setErrors(err.body.fields);
      setFormError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const role = invite?.role === 'DRIVER' ? 'a driver' : ROLE_OPTIONS.find((r) => r.value === invite?.role)?.label.toLowerCase();

  return (
    <AuthLayout>
          {loadError ? (
            <>
              <h1 className="text-xl font-[650]">This link doesn&apos;t work any more</h1>
              <p className="mt-2 text-sm text-ink-muted">{loadError}</p>
            </>
          ) : !invite ? (
            <Skeleton />
          ) : !invite.email && !invite.phone ? (
            <>
              <h1 className="text-xl font-[650]">Hello {invite.name}</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                To sign in, ask your logistics head to add your email, then open a new invite link.
              </p>
            </>
          ) : (
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <div>
                <h1 className="text-xl font-[650]">Join {invite.companyName}</h1>
                <p className="mt-1 text-sm text-ink-muted">
                  Hello {invite.name}. You&apos;re joining as {role}. Set a password to finish.
                </p>
              </div>
              {formError && <Banner tone="danger">{formError}</Banner>}
              {invite.email ? (
                <TextField label="Your sign-in email" value={invite.email} readOnly disabled />
              ) : (
                <TextField label="Your sign-in mobile number" value={invite.phone ?? ''} readOnly disabled />
              )}
              <TextField
                label="New password"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrors((x) => ({ ...x, password: undefined }));
                }}
                error={errors.password}
                help="At least 8 characters, with a letter and a number."
              />
              <TextField
                label="Type it again"
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value);
                  setErrors((x) => ({ ...x, confirm: undefined }));
                }}
                error={errors.confirm}
              />
              <Button type="submit" loading={busy} className="w-full">
                {busy ? 'Setting up…' : 'Set password and continue'}
              </Button>
            </form>
          )}
    </AuthLayout>
  );
}
