'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { homeFor, inWorkspace, isPhoneLike, safeNext } from '@/utils/auth.utils';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import type { SessionUser } from '@/types/auth.types';

function DriverLoginForm() {
  const { status, user, login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<{ phone?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  // A driver goes to the trip screens (or back to the page they asked for); anyone else goes to their own home.
  const target = (u: SessionUser) => (u.role === 'DRIVER' && next !== '/' && inWorkspace(u, next) ? next : homeFor(u));

  useEffect(() => {
    if (status === 'signed-in' && user) router.replace(target(user));
  }, [status, user, next, router]); // target only depends on next and user

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const errs: typeof errors = {};
    if (!phone.trim()) errs.phone = 'Enter your mobile number.';
    else if (!isPhoneLike(phone)) errs.phone = 'Enter your 10-digit mobile number.';
    if (!password) errs.password = 'Enter your password.';
    setErrors(errs);
    if (errs.phone) return phoneRef.current?.focus();
    if (errs.password) return pwRef.current?.focus();
    setBusy(true);
    try {
      const u = await login(phone.trim(), password);
      router.replace(target(u));
    } catch (err) {
      setFormError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
      setPassword('');
      pwRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {formError && (
        <p role="alert" className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]">
          {formError}
        </p>
      )}
      <TextField
        ref={phoneRef}
        label="Mobile number"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        required
        value={phone}
        onChange={(e) => {
          setPhone(e.target.value);
          if (errors.phone) setErrors((x) => ({ ...x, phone: undefined }));
        }}
        error={errors.phone}
        placeholder="+91 98765 43210"
        className="min-h-[48px] text-base"
      />
      <TextField
        ref={pwRef}
        label="Password"
        type={showPw ? 'text' : 'password'}
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          if (errors.password) setErrors((x) => ({ ...x, password: undefined }));
        }}
        error={errors.password}
        className="min-h-[48px] text-base"
        trailing={
          <button
            type="button"
            onClick={() => setShowPw((s) => !s)}
            aria-pressed={showPw}
            className="min-h-[44px] rounded-lg px-3 text-[13px] font-semibold text-brand-dark hover:bg-brand-tint"
          >
            {showPw ? 'Hide' : 'Show'}
          </button>
        }
      />
      <Button type="submit" loading={busy} className="mt-1 min-h-[48px] w-full text-base">
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
      <p className="text-center text-xs text-ink-muted">Forgot your password? Ask your transport company for a new link.</p>
      <p className="text-center text-xs text-ink-muted">
        <Link href="/login" className="inline-flex min-h-[44px] items-center font-semibold text-brand-dark underline">
          Shipper or carrier? Sign in here
        </Link>
      </p>
    </form>
  );
}

export default function DriverLoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-btn bg-brand font-display text-lg font-bold text-white">
            D
          </span>
          <div>
            <div className="font-display text-lg font-bold leading-tight">DigitRell TMS</div>
            <div className="text-xs text-ink-muted">Driver app</div>
          </div>
        </div>
        <section className="rounded-card border border-line bg-white p-6 sm:p-7">
          <h1 className="text-[22px] font-bold">Driver sign-in</h1>
          <p className="mb-5 mt-1 text-sm text-ink-muted">Sign in with your mobile number to see and update your trips.</p>
          <Suspense fallback={null}>
            <DriverLoginForm />
          </Suspense>
        </section>
      </div>
    </main>
  );
}
