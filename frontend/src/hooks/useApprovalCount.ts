'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

/** Approvals waiting: refreshed on every navigation and when a screen decides one. */
export function useApprovalCount(path: string, pathname: string, signedIn: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    const load = () =>
      api<{ count: number }>(path)
        .then((r) => alive && setCount(r.count))
        .catch(() => undefined);
    load();
    window.addEventListener('dtms:approvals-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('dtms:approvals-changed', load);
    };
  }, [path, pathname, signedIn]);
  return count;
}
