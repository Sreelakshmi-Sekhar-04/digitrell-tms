'use client';

import { useState } from 'react';
import { Tabs } from '@/components/ui/Tabs';
import { EarningsView } from '@/components/driver/EarningsView';
import { HistoryView } from '@/components/driver/HistoryView';
import { SettlementsView } from '@/components/driver/SettlementsView';
import { PageTitle } from '@/components/driver/DriverParts';

type Tab = 'month' | 'settlements' | 'history';

export default function DriverEarningsPage() {
  const [tab, setTab] = useState<Tab>('month');
  return (
    <>
      <PageTitle subtitle="What you earned, what is paid and what is still to come.">Earnings</PageTitle>
      <div className="mb-4">
        <Tabs<Tab>
          label="Earnings views"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'month', label: 'This month' },
            { id: 'settlements', label: 'Settlements' },
            { id: 'history', label: 'Trip history' },
          ]}
        />
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'month' ? <EarningsView /> : tab === 'settlements' ? <SettlementsView /> : <HistoryView />}
      </div>
    </>
  );
}
