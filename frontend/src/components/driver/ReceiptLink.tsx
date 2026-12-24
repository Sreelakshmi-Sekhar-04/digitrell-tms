'use client';

import { useState } from 'react';
import { API_URL, tokenStore } from '@/lib/api';

/** Opens a receipt (a protected file) in a new tab: fetched with the session token, shown from a blob URL. */
export function ReceiptLink({ path, label = 'View receipt' }: { path: string; label?: string }) {
  const [error, setError] = useState('');
  const open = async () => {
    setError('');
    const tab = window.open('', '_blank');
    try {
      const token = tokenStore.get();
      const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error('missing');
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch {
      tab?.close();
      setError('The receipt could not be opened.');
    }
  };
  return (
    <span>
      <button type="button" onClick={open} className="min-h-[36px] text-sm font-semibold text-brand-dark underline">
        {label}
      </button>
      {error && (
        <span role="alert" className="ml-2 text-xs font-semibold text-tone-danger">
          {error}
        </span>
      )}
    </span>
  );
}
