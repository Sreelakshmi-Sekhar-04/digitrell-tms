import { rupees } from '@/utils/format.utils';
import type { EwbList, LoadDetail } from '@/types/carrier.types';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { AssignForm } from '@/components/carrier/execution/AssignForm';
import { AssignedPanel } from '@/components/carrier/execution/AssignedPanel';
import { DeliveredPanel } from '@/components/carrier/road/DeliveredPanel';
import { HoldPanel } from '@/components/carrier/road/HoldPanel';
import { RoadPanel } from '@/components/carrier/road/RoadPanel';
import { ClosedPanel, InvoicePanel, InvoicedPanel } from '@/components/carrier/BillingPanels';
import { InfoPanel } from '@/components/carrier/load/InfoPanel';

/** The panel for a load by its state: assign, LR, road, hold, delivered, billing. */
export function StatusPanel({ load, ewb = null, onDone }: { load: LoadDetail; ewb?: EwbList | null; onDone: () => void }) {
  const x = load.execution;
  const amt = (n: number | null | undefined) => (n != null ? rupees(n) : '—');
  switch (load.panel) {
    case 'accepted': // legacy rows only; accepting now awards at once
      return (
        <InfoPanel
          title={`You accepted · ${amt(load.amount)}`}
          chip={{ label: 'Awaiting shipper approval', tone: 'progress' }}
        >
          You accepted. Waiting for the shipper’s approval.
        </InfoPanel>
      );
    case 'quoted':
      return (
        <InfoPanel
          title={`Quote sent · ${amt(load.amount)}`}
          chip={{ label: 'Quote sent', tone: 'progress' }}
        >
          Quote sent, waiting for the shipper. You will see here if you are selected.
        </InfoPanel>
      );
    case 'closedRequest':
      return (
        <InfoPanel title={load.label} chip={{ label: load.label, tone: 'neutral' }}>
          {load.nextStep}.
        </InfoPanel>
      );
    case 'cancelled':
      return (
        <InfoPanel title="Cancelled by the shipper" chip={{ label: 'Cancelled', tone: 'neutral' }}>
          Nothing more is needed from you on this shipment.
        </InfoPanel>
      );
    case 'won':
      return (
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">You won this shipment · {amt(x?.awardedAmount)}</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Next: assign a truck and driver. Only {load.truckType} trucks with valid documents, and free drivers
                whose licence covers the truck, are listed.
              </p>
            </div>
            <Chip tone="action">Won</Chip>
          </div>
          {x?.assignment && <AssignForm load={load} onDone={onDone} />}
        </Card>
      );
    case 'assigned':
      return <AssignedPanel load={load} ewb={ewb} onDone={onDone} />;
    case 'ready':
    case 'transit':
      return <RoadPanel load={load} onDone={onDone} />;
    case 'hold':
      return <HoldPanel load={load} onDone={onDone} />;
    case 'delivered':
      return <DeliveredPanel load={load} onDone={onDone} />;
    case 'unbilled':
      return <InvoicePanel load={load} onDone={onDone} />;
    case 'invoiced':
      return x?.invoice?.status === 'QUERIED' ? (
        <InvoicePanel load={load} onDone={onDone} />
      ) : (
        <InvoicedPanel load={load} onDone={onDone} />
      );
    case 'closed':
      return <ClosedPanel load={load} />;
    default:
      return null;
  }
}
