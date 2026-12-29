'use client';

import { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { hasRole } from '@/utils/carrier.utils';
import { FLEET_TABS } from '@/constants/carrier.constants';
import type { FleetTabId } from '@/types/carrier.types';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Tabs } from '@/components/ui/Tabs';
import { TrucksTab } from '@/components/carrier/TrucksTab';
import { DriversTab } from '@/components/carrier/DriversTab';
import { RateCardsTab } from '@/components/carrier/RateCardsTab';
import { CarrierUsersTab } from '@/components/carrier/CarrierUsersTab';
import { ProfileTab } from '@/components/carrier/ProfileTab';

/** Fleet and rates (carrier spec C3, C5, C6). Traffic manager: trucks and drivers. Owner: rates, users, profile. */
function FleetInner() {
  const { user } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (FLEET_TABS.find((t) => t.id === params.get('tab'))?.id ?? 'trucks') as FleetTabId;
  const [addSignal, setAddSignal] = useState(0);
  const isOwner = hasRole(user, 'OWNER');
  const isTraffic = hasRole(user, 'TRAFFIC_MANAGER');
  const canEdit: Record<FleetTabId, boolean> = {
    trucks: isTraffic,
    drivers: isTraffic,
    rates: isOwner,
    users: isOwner,
    profile: isOwner,
  };
  const def = FLEET_TABS.find((t) => t.id === tab)!;
  const who = tab === 'trucks' || tab === 'drivers' ? 'traffic manager' : 'owner';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Carrier management"
        subtitle={
          canEdit[tab]
            ? 'Edit a row to change it. Every change is logged with your name.'
            : `You can view this tab. Only the ${who} can change it.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <LinkButton href="/carrier/fleet/availability" data-testid="fleet-availability-link" variant="secondary">
              <Icon name="calendar" size={15} />
              Availability by date
            </LinkButton>
            {def.add && canEdit[tab] && <Button onClick={() => setAddSignal((n) => n + 1)}>+ Add {def.add}</Button>}
          </div>
        }
      />
      <Card>
        <Tabs
          label="Carrier management"
          tabs={FLEET_TABS}
          value={tab}
          onChange={(id) => {
            setAddSignal(0);
            router.replace(`${pathname}?tab=${id}`, { scroll: false });
          }}
        />
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'trucks' && <TrucksTab canManage={canEdit.trucks} addSignal={addSignal} />}
          {tab === 'drivers' && (
            <DriversTab
              canManage={canEdit.drivers}
              canInviteApp={isTraffic || isOwner}
              canApproveUpi={isTraffic || isOwner}
              canVerifyUpi={hasRole(user, 'TRAFFIC_MANAGER', 'OWNER', 'ACCOUNTS')}
              addSignal={addSignal}
            />
          )}
          {tab === 'rates' && <RateCardsTab canManage={canEdit.rates} addSignal={addSignal} />}
          {tab === 'users' && <CarrierUsersTab canManage={canEdit.users} addSignal={addSignal} />}
          {tab === 'profile' && <ProfileTab canManage={canEdit.profile} />}
        </div>
      </Card>
    </div>
  );
}

export default function CarrierFleetPage() {
  return (
    <Suspense fallback={null}>
      <FleetInner />
    </Suspense>
  );
}
