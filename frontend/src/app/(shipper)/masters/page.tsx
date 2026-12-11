'use client';

import { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { CarriersTab } from '@/components/masters/CarriersTab';
import { RateCardsTab } from '@/components/masters/RateCardsTab';
import { LanesTab } from '@/components/masters/LanesTab';
import { AddressesTab } from '@/components/masters/AddressesTab';
import { ConsigneesTab } from '@/components/masters/ConsigneesTab';
import { UsersTab } from '@/components/masters/UsersTab';
import { BulkUpload } from '@/components/bulk/BulkUpload';
import { MASTER_BULK, MASTER_TABS } from '@/constants/master.constants';
import type { MasterTabId } from '@/types/master.types';

function MastersInner() {
  const { user } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tabs = MASTER_TABS.filter((t) => t.id !== 'consignees' || can(user, 'consignee.view'));
  const tab = (tabs.find((t) => t.id === params.get('tab'))?.id ?? 'carriers') as MasterTabId;
  const [addSignal, setAddSignal] = useState(0);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [rateCardFor, setRateCardFor] = useState<string | null>(null);
  const isHead = user?.role === 'LOGISTICS_HEAD';
  const go = (id: MasterTabId) => {
    setAddSignal(0);
    setBulkOpen(false);
    router.replace(`${pathname}?tab=${id}`, { scroll: false });
  };
  // Anyone can add an address (they need it to book); carriers, rate cards, lanes and users are the logistics head's.
  const canAdd = tab === 'addresses' || (tab === 'consignees' ? can(user, 'consignee.create') : isHead);
  const def = MASTER_TABS.find((t) => t.id === tab)!;
  const bulk = canAdd ? MASTER_BULK[tab] : undefined;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Master data"
        subtitle={
          isHead
            ? 'Carriers, their rate cards, lanes, addresses and users. Edit a row to change it; every change is logged with your name.'
            : 'You can add and edit addresses. Carriers, rate cards, lanes and users are managed by your logistics head.'
        }
        actions={
          canAdd ? (
            <>
              {bulk && (
                <Button variant="secondary" onClick={() => setBulkOpen(true)}>
                  Bulk upload
                </Button>
              )}
              <Button onClick={() => setAddSignal((n) => n + 1)}>+ Add {def.add}</Button>
            </>
          ) : undefined
        }
      />
      <Card className="overflow-hidden">
        <Tabs label="Master data" tabs={tabs} value={tab} onChange={go} />
        <div key={reload} role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'carriers' && (
            <CarriersTab
              canManage={isHead}
              addSignal={addSignal}
              onOpenRateCard={(id) => {
                setRateCardFor(id);
                go('rate-cards');
              }}
            />
          )}
          {tab === 'rate-cards' && (
            <RateCardsTab
              canManage={isHead}
              addSignal={addSignal}
              openCarrierId={rateCardFor}
              onOpened={() => setRateCardFor(null)}
            />
          )}
          {tab === 'lanes' && <LanesTab canManage={isHead} addSignal={addSignal} />}
          {tab === 'addresses' && <AddressesTab addSignal={addSignal} />}
          {tab === 'consignees' && (
            <ConsigneesTab
              canCreate={can(user, 'consignee.create')}
              canUpdate={can(user, 'consignee.update')}
              addSignal={addSignal}
            />
          )}
          {tab === 'users' && <UsersTab canManage={isHead} addSignal={addSignal} />}
        </div>
      </Card>
      {bulk && (
        <BulkUpload
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          base={bulk.base}
          noun={bulk.noun}
          title={`Bulk upload ${bulk.plural}`}
          columns={bulk.columns}
          onImported={() => setReload((n) => n + 1)}
        />
      )}
    </div>
  );
}

export default function MastersPage() {
  return (
    <Suspense fallback={null}>
      <MastersInner />
    </Suspense>
  );
}
