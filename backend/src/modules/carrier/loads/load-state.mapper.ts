import type { TripFull } from '../../tender/tender.service';
import { currentInvoice } from '../../billing/billing.service';
import { openException as openExceptionOf } from '../../trips/trip.mapper';
import { istDay } from '../../../utils/date.utils';
import { OPEN } from './load.constants';
import type { CarrierState, Extras } from './load.types';

const IST = 'Asia/Kolkata';
const fmtTime = (d: Date) =>
  d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: IST });
const fmtDateTime = (d: Date) =>
  d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: IST,
  });
const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST });
/** "14:30" today, otherwise "28 Nov, 14:30" (India time). */
const deadlineText = (d: Date) => (istDay(d) === istDay(new Date()) ? fmtTime(d) : fmtDateTime(d));

/** What this trip means for this carrier right now. */
export function carrierState(
  t: TripFull,
  carrierId: string,
  x: Extras = { pickup: false, drop: false, invoiceApproval: null },
): CarrierState {
  const q = t.quotes.find((x) => x.carrierId === carrierId);
  const mine = t.carrierId === carrierId;
  if (t.status === 'CANCELLED')
    return {
      panel: 'cancelled',
      label: 'Cancelled',
      tone: 'neutral',
      group: 'closed',
      nextStep: 'Cancelled by the shipper',
      stage: 0,
    };

  if (mine) {
    const inv = currentInvoice(t);
    switch (t.status) {
      case 'AWARDED':
      case 'SOURCING_TRUCK':
        return {
          panel: 'won',
          label: 'Won',
          tone: 'action',
          group: 'action',
          nextStep: 'Assign truck and driver',
          stage: 2,
        };
      case 'TRUCK_CONFIRMED':
        // Truck assigned; the carrier issues the LR next (trips confirmed with an LR by older flows count as ready).
        if (!t.documents.some((d) => d.kind === 'LR' && !d.isVoid)) {
          return {
            panel: 'assigned',
            label: 'Truck assigned',
            tone: 'action',
            group: 'action',
            nextStep: 'Issue the LR',
            stage: 3,
          };
        }
      // falls through
      case 'CLEARED':
      case 'READY_FOR_PICKUP':
        return {
          panel: 'ready',
          label: 'Ready for pickup',
          tone: 'progress',
          group: 'transit',
          stage: 3,
          nextStep: x.pickup
            ? 'At pickup: record Loaded when the truck leaves'
            : `${t.truckNumber ?? 'Truck'} going for pickup: record Reached pickup`,
        };
      case 'IN_TRANSIT':
        return {
          panel: 'transit',
          label: 'In transit',
          tone: 'progress',
          group: 'transit',
          stage: 4,
          nextStep: x.drop
            ? 'Reached drop: record the delivery'
            : t.eta
              ? `On the road, ETA ${fmtDateTime(t.eta)}`
              : 'On the road: share location updates',
        };
      case 'ON_HOLD': {
        const ex = openExceptionOf(t);
        if (ex?.kind === 'REFUSED')
          return {
            panel: 'hold',
            label: 'Delivery refused',
            tone: 'danger',
            group: 'waiting',
            nextStep: 'Delivery refused: waiting for the shipper’s decision',
            stage: 4,
          };
        const p = ex?.proposal as { label?: string } | null;
        const next =
          !ex || !p?.label
            ? 'Problem reported: propose a fix'
            : ex.status === 'AWAITING_SHIPPER'
              ? `Fix proposed (${p.label}): waiting for the shipper`
              : ex.status === 'REJECTED'
                ? 'Shipper rejected the fix: propose another'
                : `Fix ${ex.status === 'APPROVED' ? 'approved' : 'ready'} (${p.label}): resume the trip when done`;
        return { panel: 'hold', label: 'On hold', tone: 'danger', group: 'action', nextStep: next, stage: 4 };
      }
      case 'DELIVERED': {
        const pod = t.documents.some((d) => d.kind === 'POD' && !d.isVoid);
        const open = t.claims.find((c) => c.status === 'RAISED');
        return {
          panel: 'delivered',
          label: 'Delivered',
          tone: 'success',
          group: !pod || open ? 'action' : 'delivered',
          stage: 5,
          nextStep: open
            ? `Claim ${open.number} needs your answer`
            : pod
              ? 'POD with the shipper for review'
              : 'Upload the signed POD',
        };
      }
      case 'POD_RECEIVED': {
        const open = t.claims.find((c) => c.status === 'RAISED');
        return {
          panel: 'unbilled',
          label: 'POD received',
          tone: 'success',
          group: 'action',
          stage: 5,
          nextStep: open
            ? `Answer claim ${open.number}, then invoice`
            : x.invoiceApproval === 'PENDING'
              ? 'Invoice waiting for the owner’s approval'
              : x.invoiceApproval === 'REJECTED'
                ? 'Owner rejected the invoice: fix and send again'
                : 'Send the invoice',
        };
      }
      case 'INVOICED': {
        const overdue = inv && ['RECEIVED', 'APPROVED'].includes(inv.status) && inv.dueDate.getTime() < Date.now();
        return {
          panel: 'invoiced',
          label: inv?.status === 'QUERIED' ? 'Invoice queried' : 'Invoiced',
          tone: inv?.status === 'QUERIED' ? 'danger' : 'billing',
          group: inv?.status === 'QUERIED' ? 'action' : 'delivered',
          stage: 6,
          nextStep: !inv
            ? 'Invoiced'
            : inv.status === 'QUERIED'
              ? 'Invoice queried: send a corrected one'
              : overdue
                ? `Payment overdue since ${fmtDate(inv.dueDate)}: send a reminder`
                : `Payment due ${fmtDate(inv.dueDate)}`,
        };
      }
      case 'CLOSED':
        return {
          panel: 'closed',
          label: 'Closed',
          tone: 'success',
          group: 'closed',
          nextStep: t.closedAt ? `Paid ${fmtDate(t.closedAt)}` : 'Closed',
          stage: 7,
        };
    }
  }

  // Round still taking answers. A closed BROADCAST round with quotes (QUOTES_RECEIVED, no carrier yet) is
  // the shipper's to award, so quotesClosedAt does not end a carrier's own state there.
  const open =
    OPEN.includes(t.status as (typeof OPEN)[number]) &&
    !t.cancelledAt &&
    (!t.quotesClosedAt || (t.status === 'QUOTES_RECEIVED' && !t.carrierId));
  const quoteMode = t.sourcingMode === 'BROADCAST' && !q?.rateCardLineId;
  switch (q?.status) {
    case 'REQUESTED':
      if (!open)
        return {
          panel: 'closedRequest',
          label: t.sourcingMode ? 'Request closed' : 'Shipment went to another carrier',
          tone: 'neutral',
          group: 'closed',
          nextStep: t.sourcingMode ? 'This request is closed' : 'Shipment went to another carrier',
          stage: 1,
        };
      return {
        panel: 'offer',
        label: quoteMode ? 'Quote requested' : 'New offer',
        tone: 'action',
        group: 'action',
        nextStep: quoteMode
          ? `Send your quote${q.respondBy ? ` by ${deadlineText(q.respondBy)}` : ''}`
          : `Accept or pass${q.respondBy ? ` by ${deadlineText(q.respondBy)}` : ''}`,
        stage: 1,
      };
    case 'QUOTED':
      if (!open)
        return {
          panel: 'closedRequest',
          label: 'Not selected',
          tone: 'neutral',
          group: 'closed',
          nextStep: 'The shipper did not select your quote',
          stage: 1,
        };
      return {
        panel: 'quoted',
        label: 'Quote sent',
        tone: 'progress',
        group: 'waiting',
        nextStep: 'Quote sent, waiting for shipper',
        stage: 1,
      };
    case 'LOST':
      return {
        panel: 'closedRequest',
        label: 'Not selected',
        tone: 'neutral',
        group: 'closed',
        nextStep: 'The shipper did not select your quote',
        stage: 1,
      };
    case 'WITHDRAWN':
      return {
        panel: 'closedRequest',
        label: 'No longer needed',
        tone: 'neutral',
        group: 'closed',
        nextStep: 'The shipper no longer needs this quote',
        stage: 1,
      };
    // ACCEPTED and REJECTED_BY_SHIPPER are legacy: no longer written (accept awards at once); kept for old rows.
    case 'ACCEPTED':
      if (!open)
        return {
          panel: 'closedRequest',
          label: 'Shipment went to another carrier',
          tone: 'neutral',
          group: 'closed',
          nextStep: 'Shipment went to another carrier',
          stage: 1,
        };
      return {
        panel: 'accepted',
        label: 'Awaiting shipper approval',
        tone: 'progress',
        group: 'waiting',
        nextStep: 'You accepted. Waiting for the shipper’s approval.',
        stage: 1,
      };
    case 'REJECTED_BY_SHIPPER':
      return {
        panel: 'closedRequest',
        label: 'Not approved',
        tone: 'neutral',
        group: 'closed',
        nextStep: 'The shipper did not approve this shipment.',
        stage: 1,
      };
    case 'AWARDED':
      return {
        panel: 'won',
        label: 'Won',
        tone: 'action',
        group: 'action',
        nextStep: 'Assign truck and driver',
        stage: 2,
      };
    case 'DECLINED':
      return {
        panel: 'closedRequest',
        label: 'You passed',
        tone: 'neutral',
        group: 'closed',
        nextStep: 'You passed',
        stage: 1,
      };
    case 'EXPIRED':
      return {
        panel: 'closedRequest',
        label: 'Offer expired',
        tone: 'neutral',
        group: 'closed',
        nextStep: 'Offer expired (no answer in time)',
        stage: 1,
      };
    default:
      // WITHDRAWN, LOST or anything else: the load went elsewhere.
      return {
        panel: 'closedRequest',
        label: 'Shipment went to another carrier',
        tone: 'neutral',
        group: 'closed',
        nextStep: 'Shipment went to another carrier',
        stage: 1,
      };
  }
}
