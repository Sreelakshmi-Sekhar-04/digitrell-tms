'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { adminApi } from '@/utils/admin.utils';
import type { PlatformStaff } from '@/types/admin.types';

type Status = 'loading' | 'signed-in' | 'signed-out';

interface AdminAuthState {
  status: Status;
  staff: PlatformStaff | null;
  login: (email: string, password: string) => Promise<PlatformStaff>;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthState | null>(null);

/** Staff session for /admin only. Independent of the tenant AuthProvider. */
export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [staff, setStaff] = useState<PlatformStaff | null>(null);

  useEffect(() => {
    adminApi<{ user: PlatformStaff }>('/auth/me')
      .then(({ user }) => {
        setStaff(user);
        setStatus('signed-in');
      })
      .catch(() => {
        setStaff(null);
        setStatus('signed-out');
      });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await adminApi<{ user: PlatformStaff }>('/auth/login', { method: 'POST', json: { email, password } });
    setStaff(res.user);
    setStatus('signed-in');
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await adminApi('/auth/logout', { method: 'POST' });
    } catch {
      /* dropped locally either way */
    }
    setStaff(null);
    setStatus('signed-out');
  }, []);

  const value = useMemo(() => ({ status, staff, login, logout }), [status, staff, login, logout]);
  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return ctx;
}
