'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { adminApi, errorText } from '@/utils/admin.utils';
import type { HealthResult } from '@/types/admin.types';

const Stat = ({ label, children, testid }: { label: string; children: ReactNode; testid?: string }) => (
  <Card className="p-4">
    <div className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</div>
    <div className="mt-1 text-xl font-bold" data-testid={testid}>
      {children}
    </div>
  </Card>
);

/** Read-only platform health: counts and statuses only. */
export function HealthPage() {
  const [h, setH] = useState<HealthResult | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setH(await adminApi<HealthResult>('/health'));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Health"
        subtitle="Is the platform up, and what is it holding right now."
        actions={
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            Refresh
          </Button>
        }
      />
      {error && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {error}
        </p>
      )}
      {!h && !error && <Skeleton lines={5} />}
      {h && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="health-grid">
          <Stat label="API" testid="health-api">
            <Chip tone={h.api.up ? 'success' : 'danger'}>{h.api.up ? 'Up' : 'Down'}</Chip>
          </Stat>
          <Stat label="Database" testid="health-db">
            <Chip tone={h.db.up ? 'success' : 'danger'}>{h.db.up ? `Up, ${h.db.latencyMs} ms` : 'Down'}</Chip>
          </Stat>
          {h.migration && (
            <Stat label="Latest migration" testid="health-migration">
              <span className="break-all text-sm">{h.migration.latest ?? 'none'}</span>
              {h.migration.failed > 0 && (
                <div className="mt-1">
                  <Chip tone="danger">{h.migration.failed} failed</Chip>
                </div>
              )}
            </Stat>
          )}
          {h.companiesByStatus && (
            <Stat label="Companies by status" testid="health-companies">
              <div className="flex flex-wrap gap-2 text-sm">
                {Object.entries(h.companiesByStatus).map(([s, n]) => (
                  <Chip key={s}>
                    {s.toLowerCase()}: {n}
                  </Chip>
                ))}
              </div>
            </Stat>
          )}
          {h.activeSessions && (
            <Stat label="Active sessions" testid="health-sessions">
              {h.activeSessions.customers} <span className="text-sm font-normal text-ink-muted">customers</span>, {h.activeSessions.staff} <span className="text-sm font-normal text-ink-muted">staff</span>
            </Stat>
          )}
          {h.tripsToday !== undefined && (
            <Stat label="Trips created today" testid="health-trips">
              {h.tripsToday}
            </Stat>
          )}
          {h.pendingNotifications !== undefined && (
            <Stat label="Unread notifications" testid="health-notifications">
              {h.pendingNotifications}
            </Stat>
          )}
          {h.failedLogins24h && (
            <Stat label="Staff sign-in lockouts (24 h)" testid="health-logins">
              {h.failedLogins24h.staffLockouts}
              <p className="mt-1 text-xs font-normal text-ink-muted">
                {h.failedLogins24h.staffLockedNow} locked now. {h.failedLogins24h.note}
              </p>
            </Stat>
          )}
        </div>
      )}
      {h && <p className="text-xs text-ink-muted">Checked {new Date(h.checkedAt).toLocaleTimeString('en-IN')}. No settings, keys or customer data are shown here.</p>}
    </div>
  );
}
