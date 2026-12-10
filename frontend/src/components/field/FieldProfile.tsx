'use client';

import type { ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

/** Profile tab of a field app: who is signed in, the linked record's details, and sign out. */
export function FieldProfile({ rows, title }: { title: string; rows: [string, ReactNode][] }) {
  const { user, logout } = useAuth();
  return (
    <>
      <h1 className="text-xl font-bold">Profile</h1>
      <Card className="p-4">
        <h2 className="text-base font-semibold">{user?.name}</h2>
        <p className="text-sm text-ink-muted">{title}</p>
        <dl className="mt-3 grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="font-medium">{v || '—'}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Button variant="secondary" onClick={() => logout()}>
        Sign out
      </Button>
    </>
  );
}
