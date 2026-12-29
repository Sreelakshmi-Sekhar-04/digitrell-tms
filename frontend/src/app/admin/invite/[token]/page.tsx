'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { ADMIN_MIN_PASSWORD } from '@/constants/admin.constants';
import { adminApi, errorText, fieldErrors } from '@/utils/admin.utils';

/** A new DigitRell staff member opens their one-time invite link and chooses their own password. */
export default function StaffInvitePage() {
  const { token } = useParams<{ token: string }>();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fe, setFe] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await adminApi('/auth/invite', { method: 'POST', json: { token, password } });
      setDone(true);
    } catch (e) {
      setFe(fieldErrors(e));
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <section className="w-full max-w-[420px] rounded-card border border-line bg-surface p-6 sm:p-7">
        <h1 className="text-xl font-semibold">Join DigitRell admin</h1>
        {done ? (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-sm">Your password is set. You can sign in now.</p>
            <Link href="/admin/login" className="font-semibold text-brand-dark hover:underline" data-testid="invite-done">
              Go to staff sign-in
            </Link>
          </div>
        ) : (
          <form
            className="mt-4 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <TextField label="Choose a password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fe.password} help={`At least ${ADMIN_MIN_PASSWORD} characters with a letter and a number.`} data-testid="invite-password" />
            {error && !fe.password && (
              <p role="alert" className="text-sm font-semibold text-tone-danger">
                {error}
              </p>
            )}
            <Button type="submit" loading={busy}>
              Set password
            </Button>
          </form>
        )}
      </section>
    </main>
  );
}
