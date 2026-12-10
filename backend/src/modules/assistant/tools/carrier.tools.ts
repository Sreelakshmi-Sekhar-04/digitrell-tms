import { prisma } from '../../../lib/prisma';
import { toNumber } from '../../../utils/number.utils';
import { getLoadDetail, listLoads } from '../../carrier/loads/load.service';
import { pendingInvoiceApprovals, type Draft } from '../../carrier/execution/invoice.service';
import { listDrivers } from '../../carrier/fleet/driver.service';
import { listTrucks } from '../../carrier/fleet/truck.service';
import { MAX_LIST_ITEMS } from '../assistant.constants';
import { redact } from '../assistant.redact';
import type { Tool } from '../assistant.types';
import { carrierPeopleNames, loadByNumber } from '../actions/carrier/carrier.shared';
import { str } from './booking.tools';

/**
 * Carrier lookup tools (owner: kiran). Every tool calls an existing carrier service with ctx.companyId and
 * ctx.user and returns only what the carrier screens show: the carrier's own contract rate, never the shipper's
 * budget, other carriers' offers or scores. Loads are named by number; ids stay on the server. Changes go
 * through an action in actions/carrier/*.action.ts, never straight from a tool.
 */

/** What "view" means: a group of the Loads screen, or a stage of the load page. */
const VIEWS = ['all', 'offers', 'awarded', 'action', 'transit', 'delivered', 'billing', 'closed'] as const;
const PANELS: Record<string, string[]> = {
  offers: ['offer'],
  awarded: ['won', 'assigned'],
  billing: ['unbilled', 'invoiced'],
};
const GROUPS = ['action', 'transit', 'delivered', 'closed'];
const NUMBER_ARG = {
  type: 'object',
  properties: { number: { type: 'string', description: 'Shipment number as shown in the app, e.g. SH-1042' } },
  required: ['number'],
};

const route = (a: string | null, b: string | null) => `${a ?? '?'} to ${b ?? '?'}`;

export const CARRIER_TOOLS: Tool[] = [
  {
    spec: {
      name: 'list_loads',
      description:
        "The carrier's shipments. view: offers (waiting for your answer), awarded (won, truck not yet on the road), action (needs you), transit (on the road), delivered, billing (to invoice or invoiced), closed, or all. q matches shipment number, shipper, city or material.",
      parameters: {
        type: 'object',
        properties: { view: { type: 'string', enum: [...VIEWS] }, q: { type: 'string' } },
      },
    },
    label: 'Looking up your shipments',
    async run(ctx, args) {
      const view = (VIEWS as readonly string[]).includes(str(args.view)) ? str(args.view) : 'all';
      const group = GROUPS.includes(view) ? view : 'all';
      const found = await listLoads(ctx.companyId, group, str(args.q).slice(0, 100));
      const rows = PANELS[view] ? found.loads.filter((l) => PANELS[view].includes(l.panel)) : found.loads;
      const names = await carrierPeopleNames(ctx.companyId);
      for (const l of rows.slice(0, MAX_LIST_ITEMS)) ctx.trips?.set(l.number, l.id);
      return {
        total: rows.length,
        counts: found.counts,
        shown: Math.min(rows.length, MAX_LIST_ITEMS),
        loads: rows.slice(0, MAX_LIST_ITEMS).map((l) => ({
          number: l.number,
          shipper: l.shipper,
          route: route(l.origin, l.destination),
          status: l.label,
          nextStep: l.nextStep,
          pickupDate: l.pickupDate,
          material: redact(l.material, names),
          weightTonnes: l.weightTonnes,
          truckType: l.truckType,
          rate: l.amount,
          answerBy: l.respondBy,
        })),
      };
    },
  },
  {
    spec: {
      name: 'get_load',
      description:
        'One shipment of the carrier by number: status, next step, route, rate, truck and driver, LR, tracking, POD, claims, problem and fix, invoice, recent activity.',
      parameters: NUMBER_ARG,
    },
    label: 'Looking up a shipment',
    async run(ctx, args) {
      const { trip } = await loadByNumber(ctx, args.number);
      const l = (await getLoadDetail(ctx.companyId, trip.id)).load;
      const ex = l.execution;
      const names = await carrierPeopleNames(ctx.companyId);
      const offer = l.offer as { respondBy: Date | null; freeTrucks: string[] } | null;
      const billing = ex?.billing as Draft | null | undefined;
      return {
        number: l.number,
        shipper: l.shipper,
        route: route(l.origin, l.destination),
        pickup: l.pickup && `${l.pickup.name}, ${l.pickup.city}`,
        drop: l.drop && `${l.drop.name}, ${l.drop.city}`,
        pickupDate: l.pickupDate,
        material: redact(l.material, names),
        weightTonnes: l.weightTonnes,
        truckType: l.truckType,
        status: l.label,
        nextStep: l.nextStep,
        rate: l.amount,
        offer: offer && { answerBy: offer.respondBy, freeTrucksOfThisType: offer.freeTrucks.length },
        ...(ex
          ? {
              truck: ex.truckNumber,
              driver: ex.driverName,
              lr: ex.lr?.number ?? null,
              eta: ex.eta,
              lastLocation: ex.lastLocation,
              reachedPickup: ex.tracking.reachedPickup,
              reachedDrop: ex.tracking.reachedDrop,
              delivered: ex.deliveredAt ? { good: ex.goodQty, damaged: ex.damagedQty } : null,
              pod: ex.pod && { uploaded: ex.pod.uploaded, accepted: ex.pod.accepted, lrOnCopyMustBe: ex.pod.lrNumber },
              claims: ex.claims.map((c) => ({
                number: c.number,
                kind: c.kind,
                qty: c.qty,
                amount: c.amount,
                status: c.status,
                description: redact(c.description, names),
                yourNote: redact(c.carrierNote, names),
              })),
              problem: ex.exception && {
                kind: ex.exception.kind,
                description: redact(ex.exception.description, names),
                status: ex.exception.status,
                fix: (ex.exception.proposal as { label?: string } | null)?.label ?? null,
              },
              invoice: ex.invoice && {
                number: ex.invoice.number,
                total: ex.invoice.total,
                status: ex.invoice.status,
                dueDate: ex.invoice.dueDate,
                overdue: ex.invoice.overdue,
                queryReason: redact(ex.invoice.queryReason, names),
              },
              toInvoice: billing && {
                freight: billing.freight,
                detention: billing.detention,
                claimDeduction: billing.claimDeduction,
                total: billing.total,
                blocked: billing.blocked?.message ?? null,
                waitingForOwner: billing.approval?.status === 'PENDING',
              },
            }
          : {}),
        recent: (l.activity as { at: Date; text: string }[])
          .slice(0, 8)
          .map((a) => ({ at: a.at, text: redact(a.text, names) })),
      };
    },
  },
  {
    spec: {
      name: 'list_fleet',
      description:
        "The carrier's trucks or drivers with their compliance status (ready, expiring papers, blocked, on a shipment). Use it to pick a truck and driver for an assignment.",
      parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['trucks', 'drivers', 'both'] } } },
    },
    label: 'Checking your fleet',
    async run(ctx, args) {
      const kind = str(args.kind);
      const out: Record<string, unknown> = {};
      if (kind !== 'drivers') {
        const { trucks, counts } = await listTrucks(ctx.companyId, false);
        out.trucks = {
          total: counts.total,
          ready: counts.ready,
          list: trucks.slice(0, MAX_LIST_ITEMS).map((t) => ({
            number: t.number,
            type: t.truckType,
            status: t.status,
            note: t.note,
            onLoad: t.currentTrip,
            usualDriver: t.usualDriver?.name ?? null,
          })),
        };
      }
      if (kind !== 'trucks') {
        const drivers = await listDrivers(ctx.companyId, ctx.user.id, false);
        out.drivers = {
          total: drivers.length,
          list: drivers.slice(0, MAX_LIST_ITEMS).map((d) => ({
            name: d.name,
            status: d.status,
            note: d.note,
            licenceClass: d.licenceClass,
            licenceExpiry: d.licenceExpiry,
            onLoad: d.currentTrip,
          })),
        };
      }
      return out;
    },
  },
  {
    spec: {
      name: 'list_claims',
      description: 'Claims the shipper raised that are waiting for the carrier to accept or dispute.',
      parameters: { type: 'object', properties: {} },
    },
    label: 'Checking claims',
    async run(ctx) {
      const rows = await prisma.claim.findMany({
        where: { status: 'RAISED', trip: { carrierId: ctx.companyId } },
        orderBy: { createdAt: 'asc' },
        include: { trip: { select: { id: true, number: true } } },
        take: MAX_LIST_ITEMS,
      });
      for (const c of rows) ctx.trips?.set(c.trip.number, c.trip.id);
      const names = await carrierPeopleNames(ctx.companyId);
      return {
        count: rows.length,
        claims: rows.map((c) => ({
          claim: c.number,
          load: c.trip.number,
          kind: c.kind,
          qty: c.qty,
          amount: toNumber(c.amount),
          description: redact(c.description, names),
        })),
      };
    },
  },
  {
    spec: {
      name: 'list_billing',
      description:
        'Billing work: shipments ready to invoice (POD accepted), invoices queried by the shipper, unpaid invoices past their due date, and, for the owner, invoices waiting for approval.',
      parameters: { type: 'object', properties: {} },
    },
    label: 'Checking invoices',
    async run(ctx) {
      const found = await listLoads(ctx.companyId, 'all', '');
      const mine = found.loads;
      const waiting = ctx.user.roles.includes('OWNER') ? await pendingInvoiceApprovals(ctx.companyId) : [];
      const names = waiting.length ? await carrierPeopleNames(ctx.companyId) : [];
      const pick = (rows: typeof mine) =>
        rows.slice(0, MAX_LIST_ITEMS).map((l) => {
          ctx.trips?.set(l.number, l.id);
          return { number: l.number, shipper: l.shipper, rate: l.amount, status: l.label, nextStep: l.nextStep };
        });
      return {
        toInvoice: pick(mine.filter((l) => l.panel === 'unbilled')),
        invoiceQueried: pick(mine.filter((l) => l.panel === 'invoiced' && l.label === 'Invoice queried')),
        paymentOverdue: pick(mine.filter((l) => l.panel === 'invoiced' && /overdue/i.test(l.nextStep))),
        waitingForOwnerApproval: waiting.slice(0, MAX_LIST_ITEMS).map((a) => ({
          load: a.ref,
          summary: redact(a.summary, names),
          reason: redact(a.reason, names),
        })),
      };
    },
  },
];
