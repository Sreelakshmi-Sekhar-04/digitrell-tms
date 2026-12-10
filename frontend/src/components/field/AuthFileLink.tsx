'use client';

import { useState } from 'react';
import { API_URL, tokenStore } from '@/lib/api';

/** Opens a protected file (photo or PDF) in a new tab: the API needs the session token, so it is fetched first. */
export function AuthFileLink({ path, children }: { path: string; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    const w = window.open('', '_blank');
    try {
      const token = tokenStore.get();
      const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      if (w) w.location.href = url;
    } catch {
      w?.close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={open} disabled={busy} className="font-semibold text-brand-dark underline-offset-2 hover:underline">
      {children}
    </button>
  );
}
