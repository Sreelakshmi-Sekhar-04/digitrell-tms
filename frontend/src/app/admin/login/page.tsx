'use client';

import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useAdminAuth } from '@/components/admin/AdminAuth';
import { EMAIL_RE } from '@/constants/auth.constants';
import { ADMIN_MIN_PASSWORD } from '@/constants/admin.constants';

/** Only an /admin page is a valid place to land after signing in. */
const safeAdminNext = (n: string | null) => (n && /^\/admin(\/[\w-]*)*$/.test(n) && n !== '/admin/login' ? n : '/admin/accounts');

function AdminLoginForm() {
  const { status, login } = useAdminAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeAdminNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (status === 'signed-in') router.replace(next);
  }, [status, next, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const errs: typeof errors = {};
    if (!email.trim()) errs.email = 'Enter your DigitRell email.';
    else if (!EMAIL_RE.test(email.trim())) errs.email = 'Enter a valid email, like name@digitrell.com.';
    if (!password) errs.password = 'Enter your password.';
    else if (password.length < ADMIN_MIN_PASSWORD) errs.password = `Staff passwords are at least ${ADMIN_MIN_PASSWORD} characters.`;
    setErrors(errs);
    if (errs.email) return emailRef.current?.focus();
    if (errs.password) return pwRef.current?.focus();
    setBusy(true);
    try {
      await login(email.trim(), password);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError && err.body.fields) setErrors(err.body.fields);
      setFormError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
      setPassword('');
      pwRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" aria-describedby={formError ? 'admin-form-error' : undefined}>
      {formError && (
        <p id="admin-form-error" role="alert" className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]">
          {formError}
        </p>
      )}
      <TextField
        ref={emailRef}
        label="DigitRell email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={errors.email}
        placeholder="name@digitrell.com"
      />
      <TextField
        ref={pwRef}
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errors.password}
      />
      <Button type="submit" loading={busy} className="mt-1 w-full">
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
      <p className="text-center text-xs text-ink-muted">For DigitRell staff only. Customers sign in at the main sign-in page.</p>
    </form>
  );
}

export default function AdminLoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-btn bg-ink font-display text-lg font-bold text-white">
            D
          </span>
          <div>
            <div className="font-display text-lg font-bold leading-tight">DigitRell admin</div>
            <div className="text-xs text-ink-muted">Staff console</div>
          </div>
        </div>
        <section className="rounded-card border border-line bg-white p-6 sm:p-7">
          <h1 className="text-[22px] font-bold">Staff sign-in</h1>
          <p className="mb-5 mt-1 text-sm text-ink-muted">Onboard, manage and support DigitRell customers.</p>
          <Suspense fallback={null}>
            <AdminLoginForm />
          </Suspense>
        </section>
      </div>
    </main>
  );
}
