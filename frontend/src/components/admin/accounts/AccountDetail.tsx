'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Card, PageHeader, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { Tabs } from '@/components/ui/Tabs';
import { COMPANY_STATE_UI, COMPANY_STATUS_UI, COMPANY_TYPE_LABELS, WAITING_APPROVAL_UI } from '@/constants/admin.constants';
import { adminApi, errorText } from '@/utils/admin.utils';
import type { CompanyDetail, InviteResult } from '@/types/admin.types';
import { useAdminAuth } from '../AdminAuth';
import { SetupTab } from './SetupTab';
import { SupportTab } from './SupportTab';
import { StatusTab } from './StatusTab';
import { UsersTab } from './UsersTab';
import { ApprovalCard } from './ApprovalCard';
import { InviteLink } from './InviteLink';

type Tab = 'setup' | 'users' | 'status' | 'support';

/** One customer account: Setup (checklist, profile, series), Users, Status. Support staff see all of it but change nothing. */
export function AccountDetail({ id }: { id: string }) {
  const { staff } = useAdminAuth();
  const [data, setData] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('setup');
  const [approved, setApproved] = useState<{ invite: InviteResult; who: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await adminApi<CompanyDetail>(`/companies/${id}`));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error)
    return (
      <Card className="p-6">
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {error}
        </p>
        <Link href="/admin/accounts" className="mt-3 inline-block text-sm font-semibold text-brand-dark">
          Back to accounts
        </Link>
      </Card>
    );
  if (!data) return <Skeleton lines={6} />;
  const { company } = data;
  const canWrite = staff?.role === 'PLATFORM_ADMIN';

  return (
    <div className="flex flex-col gap-5">
      <div className="text-sm">
        <Link href="/admin/accounts" className="font-semibold text-brand-dark hover:underline">
          Customer accounts
        </Link>
      </div>
      <PageHeader
        title={company.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {COMPANY_TYPE_LABELS[company.type]}
            {company.waitingApproval ? (
              <Chip tone={WAITING_APPROVAL_UI.tone}>{WAITING_APPROVAL_UI.label}</Chip>
            ) : (
              <>
                <Chip tone={COMPANY_STATE_UI[company.state].tone}>{COMPANY_STATE_UI[company.state].label}</Chip>
                {company.state !== 'SUSPENDED' && company.status === 'INVITED' && <Chip tone={COMPANY_STATUS_UI.INVITED.tone}>Invited</Chip>}
              </>
            )}
          </span>
        }
      />
      {company.state === 'SUSPENDED' && (
        <p role="status" className="rounded-btn bg-tone-danger-bg p-3 text-sm text-tone-danger" data-testid="suspended-banner">
          Suspended: its users cannot sign in. Reason: {company.suspendedReason}
        </p>
      )}
      {data.approval && (
        <ApprovalCard
          company={company}
          approval={data.approval}
          canWrite={canWrite}
          onApproved={async (invite, who) => {
            setApproved({ invite, who });
            await load();
          }}
        />
      )}
      {approved && (
        <Card className="flex flex-col gap-3 p-5" data-testid="approve-success">
          <p role="status" className="text-sm font-semibold">
            Approved. {approved.who} signs in with that email once they have set their password.
          </p>
          <InviteLink invite={approved.invite} who={approved.who} />
        </Card>
      )}
      <Card>
        <Tabs
          label="Account"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'setup', label: 'Setup', count: data.checklist.total - data.checklist.done || undefined },
            { id: 'users', label: 'Users', count: data.users.length },
            { id: 'status', label: 'Status' },
            { id: 'support', label: 'Support view' },
          ]}
        />
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="p-5">
          {tab === 'setup' && <SetupTab data={data} canWrite={canWrite} reload={load} />}
          {tab === 'users' && <UsersTab data={data} canWrite={canWrite} reload={load} />}
          {tab === 'status' && <StatusTab data={data} canWrite={canWrite} reload={load} />}
          {tab === 'support' && <SupportTab companyId={company.id} />}
        </div>
      </Card>
    </div>
  );
}
