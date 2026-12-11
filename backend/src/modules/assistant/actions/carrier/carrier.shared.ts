import { HttpError, badRequest, forbidden, notFound } from '../../../../errors/http-error';
import { prisma } from '../../../../lib/prisma';
import { loadExtras, myTrips, syncOpen, type CarrierTrip } from '../../../carrier/loads/load.service';
import { summary } from '../../../carrier/loads/load.mapper';
import type { Actor } from '../../../../types/auth.types';
import type { Db } from '../../../trips/trip.tx';
import type { ActionResult, SummaryLine, ToolContext, ToolError } from '../../assistant.types';
import { str } from '../../tools/booking.tools';

/** Roles exactly as the carrier screens (carrier/loads/load.routes.ts). */
export const ROLE = {
  answer: {
    roles: ['OWNER', 'TRAFFIC_MANAGER'],
    message: 'Only the owner or traffic manager can answer shipment offers.',
  },
  assign: { roles: ['OWNER', 'TRAFFIC_MANAGER'], message: 'Only the owner or traffic manager can assign trucks.' },
  run: {
    roles: ['OWNER', 'TRAFFIC_MANAGER'],
    message: 'Only the owner or traffic manager can record shipment steps, problems, the POD and claims.',
  },
  bill: {
    roles: ['OWNER', 'ACCOUNTS'],
    message: 'Only the owner or accounts can send invoices and payment reminders.',
  },
  owner: { roles: ['OWNER'], message: 'Only the owner can decide invoice approvals.' },
} as const;

/** Throws 403 with the screen's wording when the signed-in user holds none of the roles. */
export function needRole(ctx: ToolContext, r: { roles: readonly string[]; message: string }) {
  if (!ctx.user.roles.some((x) => r.roles.includes(x))) throw forbidden(r.message);
}

/**
 * Names to hide from the model on the carrier side: users of the carrier's company and of the shippers it works
 * with, plus its drivers. Only used to redact free text, never returned.
 */
export async function carrierPeopleNames(carrierId: string): Promise<string[]> {
  const links = await prisma.shipperCarrier.findMany({ where: { carrierId }, select: { shipperId: true } });
  const companyIds = [carrierId, ...new Set(links.map((l) => l.shipperId))];
  const [users, drivers] = await Promise.all([
    prisma.user.findMany({ where: { companyId: { in: companyIds } }, select: { name: true } }),
    prisma.driver.findMany({ where: { carrierId }, select: { name: true } }),
  ]);
  return [...users, ...drivers].map((p) => p.name);
}

export const actorOf = (ctx: ToolContext): Actor => ({ id: ctx.user.id, name: ctx.user.name, roles: ctx.user.roles });

export const wrongState = (message: string) => new HttpError(409, 'WRONG_STATE', message);

export type LoadState = ReturnType<typeof summary>;

/** One of this carrier's loads by the number the user knows it by, with the state the screens show. */
export async function loadByNumber(
  ctx: ToolContext,
  raw: unknown,
): Promise<{ trip: CarrierTrip; state: LoadState; mine: boolean }> {
  const number = str(raw);
  if (!number) throw badRequest('Ask the user for the shipment number.');
  await syncOpen();
  const [trip] = await myTrips(ctx.companyId, { number: { equals: number, mode: 'insensitive' } });
  if (!trip) throw notFound(`No shipment ${number} found for your company.`);
  ctx.trips?.set(trip.number, trip.id);
  const state = summary(trip, ctx.companyId, await loadExtras([trip.id]));
  return { trip, state, mine: trip.carrierId === ctx.companyId };
}

/** The same load again at confirm time (by id), for stale(). */
export async function loadById(ctx: ToolContext, id: string, db?: Db) {
  await syncOpen();
  const [trip] = await myTrips(ctx.companyId, { id }, undefined, db);
  if (!trip) return null;
  return { trip, state: summary(trip, ctx.companyId, await loadExtras([trip.id], db)) };
}

/** The route the cards show, for example "Pune to Chennai". */
export const routeOf = (s: LoadState) => `${s.origin ?? '?'} to ${s.destination ?? '?'}`;

/** The lines every load card starts with. */
export const loadLines = (s: LoadState): SummaryLine[] => [
  { label: 'Shipment', value: `${s.number}: ${routeOf(s)}` },
  { label: 'Shipper', value: s.shipper },
];

/** result.message plus the page to open. */
export const resultFor = (trip: { id: string; number: string }, message: string): ActionResult => ({
  message,
  href: `/carrier/shipments/${trip.id}`,
  tripId: trip.id,
  tripNumber: trip.number,
});

/** What the user was shown about a load; when it differs at confirm time the card is stale. */
export const stateSignature = (s: LoadState, extra = '') => `${s.panel}|${s.amount ?? ''}${extra ? `|${extra}` : ''}`;

/** Extra facts an action's card depends on besides the stage and amount, for example the assigned truck. */
export type SignatureExtra = (trip: CarrierTrip, state: LoadState) => string;

/** stale() for actions that depend on the load's stage and amount (plus an extra signature). */
export async function staleLoad(
  ctx: ToolContext,
  payload: Record<string, unknown>,
  snapshot: string | undefined,
  extra?: SignatureExtra,
  db?: Db,
) {
  const now = await loadById(ctx, String(payload.tripId), db);
  return !now || stateSignature(now.state, extra?.(now.trip, now.state)) !== snapshot;
}

const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Exact match first, then a part of it. One match resolves; none or several return the options for the model to ask about. */
export function pickOne<T>(
  list: T[],
  text: string,
  keys: (x: T) => string[],
  noun: string,
  show: (x: T) => string,
): { item: T } | ToolError {
  const t = compact(text);
  const tiers = [
    list.filter((x) => keys(x).some((k) => compact(k) === t)),
    list.filter((x) => keys(x).some((k) => compact(k).includes(t))),
  ];
  const hit = tiers.find((m) => m.length > 0) ?? [];
  if (hit.length === 1) return { item: hit[0] };
  const options = (hit.length ? hit : list).slice(0, 8).map(show);
  return {
    prepared: false,
    problems: [
      {
        field: noun,
        problem: hit.length
          ? `"${text}" matches several ${noun}s; ask which one.`
          : `No ${noun} matches "${text}"; offer the options or ask again.`,
        options,
      },
    ],
  };
}

/** A YYYY-MM-DD argument, or an empty string when the model sent nothing; anything else is a 400. */
export function dateArg(v: unknown, label: string): string {
  const s = str(v);
  if (!s) return '';
  const d = new Date(`${s}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s)
    throw badRequest(`Enter ${label} as a date, YYYY-MM-DD.`, { [label]: 'Use YYYY-MM-DD.' });
  return s;
}

/** A date and time argument (India time unless it carries a zone) as an ISO string, or '' when empty. */
export function dateTimeArg(v: unknown, label: string): string {
  const s = str(v);
  if (!s) return '';
  const d = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : `${s.replace(' ', 'T')}+05:30`);
  if (Number.isNaN(d.getTime())) throw badRequest(`Enter ${label} as a date and time, YYYY-MM-DDTHH:mm.`);
  return d.toISOString();
}

export const istText = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
