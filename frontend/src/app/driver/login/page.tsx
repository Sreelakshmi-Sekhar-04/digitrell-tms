'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { homeFor, inWorkspace, isPhoneLike, safeNext } from '@/utils/auth.utils';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/components/shell/AuthLayout';
import { TextField } from '@/components/ui/Field';
import { Banner } from '@/components/ui/Banner';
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
      {formError && <Banner tone="danger">{formError}</Banner>}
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
        className="min-h-[48px] text-[16px]"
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
        className="min-h-[48px] text-[16px]"
        trailing={
          <button
            type="button"
            onClick={() => setShowPw((s) => !s)}
            aria-pressed={showPw}
            className="min-h-[44px] rounded-btn px-3 text-xs font-semibold text-brand-dark hover:bg-brand-tint"
          >
            {showPw ? 'Hide' : 'Show'}
          </button>
        }
      />
      <Button type="submit" loading={busy} className="mt-1 min-h-[48px] w-full !text-base">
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
    <AuthLayout tagline="Driver app">
          <h1 className="text-xl font-[650]">Driver sign-in</h1>
          <p className="mb-5 mt-1 text-sm text-ink-muted">Sign in with your mobile number to see and update your trips.</p>
          <Suspense fallback={null}>
            <DriverLoginForm />
          </Suspense>
    </AuthLayout>
  );
}
