'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, TOKEN_KEY, tokenStore } from '@/lib/api';
import { clearAssistantSnapshots, clearSharedFeed, stopSnapshots } from '@/utils/assistant-persist.utils';
import { loginBody } from '@/utils/auth.utils';
import { LOADS_URL_KEY } from '@/utils/carrier.utils';
import { SHIPMENTS_LIST_KEY } from '@/utils/list-return.utils';
import type { SessionUser } from '@/types/auth.types';

type Status = 'loading' | 'signed-in' | 'signed-out';

interface AuthState {
  status: Status;
  user: SessionUser | null;
  /** `identifier` is an email or a mobile number. */
  login: (identifier: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
  adoptSession: (token: string, user: SessionUser) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    if (!tokenStore.get()) {
      setStatus('signed-out');
      return;
    }
    api<{ user: SessionUser }>('/auth/me')
      .then(({ user }) => {
        setUser(user);
        setStatus('signed-in');
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) tokenStore.clear();
        setUser(null);
        setStatus('signed-out');
      });
  }, []);

  // Another tab signed in, out or switched user: this tab would go on showing the old user's pages with the new user's
  // session. Drop what it remembers and start again. (`key` is null when all storage was cleared.)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea !== window.localStorage) return;
      if (e.key !== null && (e.key !== TOKEN_KEY || e.oldValue === e.newValue)) return;
      // Staff admin has its own session: a company sign-in must not reload it and lose a form.
      if (/^\/admin(\/|$)/.test(window.location.pathname)) return;
      stopSnapshots();
      clearAssistantSnapshots();
      clearSharedFeed();
      window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await api<{ token: string; user: SessionUser }>('/auth/login', {
      method: 'POST',
      json: loginBody(identifier, password),
    });
    tokenStore.set(res.token);
    setUser(res.user);
    setStatus('signed-in');
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      /* the session is dropped locally either way */
    }
    tokenStore.clear();
    // The remembered lists hold search text; the next person on this tab must not see it.
    try {
      sessionStorage.removeItem(SHIPMENTS_LIST_KEY);
      sessionStorage.removeItem(LOADS_URL_KEY);
    } catch {
      /* no storage, nothing kept */
    }
    setUser(null);
    setStatus('signed-out');
  }, []);

  /** Starts a session the server already created (e.g. after accepting an invite). */
  const adoptSession = useCallback((token: string, u: SessionUser) => {
    tokenStore.set(token);
    setUser(u);
    setStatus('signed-in');
  }, []);

  const value = useMemo(
    () => ({ status, user, login, logout, adoptSession }),
    [status, user, login, logout, adoptSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
