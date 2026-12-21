/**
 * Read tools for the smart booking flow: a truck recommendation from master data, and the company's recent
 * shipments as suggestions to repeat, each checked against today's masters. Nothing here changes data, and
 * no price from an old shipment is ever returned: rates are only the carriers' names on contract right now.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { DAY_MS } from '../../../constants/time.constants';
import { istToday } from '../../../utils/date.utils';
import { isoDate } from '../../../utils/format.utils';
import { recommendTruck, refreshVehicleMasters, truckTypeNames } from '../../masters/vehicle-type.service';
import { broadcastEligible, contractList } from '../../tender/sourcing.service';
import { redact } from '../assistant.redact';
import { parseUnit, toTonnes, weightProblem } from '../assistant.booking';
import type { Tool } from '../assistant.types';
import { where, str } from './booking.tools';
import { peopleNames } from './tool.helpers';

/** A rate card ending within this many days is flagged. */
export const RATE_CARD_WARN_DAYS = 30;
const SUGGESTION_LIMIT = 5;

const daysUntil = (iso: string, today: string) => Math.round((Date.parse(iso) - Date.parse(today)) / DAY_MS);

/** The company's latest bookings (newest first) with the pieces a suggestion needs; `extra` narrows them (a route, for example). */
export const fetchRecentTrips = (companyId: string, extra: Prisma.TripWhereInput = {}, take = 30) =>
  prisma.trip.findMany({
    where: { shipperId: companyId, cancelledAt: null, pickupAddressId: { not: null }, dropAddressId: { not: null }, ...extra },
    include: {
      pickupAddress: true,
      dropAddress: true,
      carrier: { select: { id: true, name: true, status: true } },
      materials: { orderBy: { position: 'asc' }, take: 1 },
    },
    orderBy: { createdAt: 'desc' },
    take,
  });

export const SMART_BOOKING_TOOLS: Tool[] = [
  {
    spec: {
      name: 'recommend_truck',
      description:
        'Which truck type fits a weight, from the company master data: the smallest active truck that carries it, a body type if the cargo needs one, and one line why. Read-only. Says "none suitable" when nothing fits. weightUnit is what the user said (t, kg or lb); never assume it.',
      parameters: {
        type: 'object',
        properties: {
          weight: { type: 'number' },
          weightUnit: { type: 'string', enum: ['t', 'kg', 'lb'] },
          refrigerated: { type: 'boolean' },
          hazardous: { type: 'boolean' },
          oversized: { type: 'boolean' },
        },
        required: ['weight', 'weightUnit'],
      },
    },
    async run(_ctx, args) {
      const unit = parseUnit(args.weightUnit);
      const weight = Number(str(args.weight).replace(',', '.'));
      if (!unit || !Number.isFinite(weight)) return { error: 'Ask the user for the weight and its unit (tonnes, kg or pounds).' };
      const bad = weightProblem(weight, unit);
      if (bad) return { error: bad };
      await refreshVehicleMasters();
      const rec = recommendTruck(toTonnes(weight, unit) * 1000, {
        refrigerated: args.refrigerated === true,
        hazardous: args.hazardous === true,
        oversized: args.oversized === true,
      });
      return rec.suitable ? rec : { suitable: false, reason: `None suitable. ${rec.reason}` };
    },
  },
  {
    spec: {
      name: 'recent_bookings',
      description:
        "The company's recent distinct shipments as suggestions to book again: pickup, drop, material, packages, weight, truck type, the carrier that carried it and its usual reporting time. Each is checked against today: saved addresses still active, truck type still offered, the previous carrier still usable on the lane, and the contract rate cards (expired or ending soon). No old price is returned. Use the values to call prepare_booking; the user still confirms the card.",
      parameters: { type: 'object', properties: {} },
    },
    async run(ctx) {
      await refreshVehicleMasters();
      const today = istToday();
      const trips = await fetchRecentTrips(ctx.companyId);
      const seen = new Set<string>();
      const picked = [];
      for (const t of trips) {
        const key = [t.pickupAddressId, t.dropAddressId, t.truckType, t.material, String(t.weightKg)].join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        picked.push(t);
        if (picked.length === SUGGESTION_LIMIT) break;
      }
      const names = await peopleNames(ctx.companyId, picked.map((t) => t.carrierId).filter((x): x is string => !!x));
      const activeTrucks = truckTypeNames();
      const suggestions = [];
      for (const t of picked) {
        const pickup = t.pickupAddress!;
        const drop = t.dropAddress!;
        const warnings: string[] = [];
        if (!pickup.isActive) warnings.push(`The pickup address ${pickup.name} is no longer active: ask for another or add it in Masters.`);
        if (!drop.isActive) warnings.push(`The drop address ${drop.name} is no longer active: ask for another or add it in Masters.`);
        const truckActive = !!t.truckType && activeTrucks.includes(t.truckType);
        if (!truckActive) warnings.push(`The truck type ${t.truckType ?? '(none)'} is no longer offered: recommend one for the weight.`);

        let contractCarriers: string[] = [];
        let previous: { name: string; usable: boolean; onContractNow: boolean; note: string } | null = null;
        if (pickup.isActive && drop.isActive && truckActive) {
          const [list, broad] = await Promise.all([
            contractList(ctx.companyId, pickup.city, drop.city, t.truckType!, today),
            broadcastEligible(ctx.companyId, pickup.city, drop.city, t.truckType!, today),
          ]);
          contractCarriers = list.map((c) => c.name);
          if (!list.length) warnings.push('No carrier has a valid contract rate for this lane today: Contract is not possible, Broadcast may be.');
          if (t.carrier) {
            const link = await prisma.shipperCarrier.findUnique({ where: { shipperId_carrierId: { shipperId: ctx.companyId, carrierId: t.carrier.id } } });
            const listed = !!link?.isActive && ['ACTIVE', 'INVITED'].includes(t.carrier.status);
            const onContractNow = list.some((c) => c.id === t.carrier!.id);
            const onLane = broad.carriers.some((c) => c.carrierId === t.carrier!.id);
            const usable = listed && (onContractNow || onLane);
            previous = {
              name: t.carrier.name,
              usable,
              onContractNow,
              note: usable
                ? onContractNow
                  ? 'Still on contract for this lane.'
                  : 'Still eligible on this lane, but with no valid contract rate today.'
                : !listed
                  ? 'No longer an active carrier on your list.'
                  : 'No longer eligible on this lane.',
            };
            if (!usable) warnings.push(`The previous carrier ${t.carrier.name} cannot be asked now (${previous.note}).`);
          }
          // Rate cards of the carriers on contract now, and of the previous carrier even when it has expired.
          const ids = new Set(list.map((c) => c.id));
          if (t.carrier) ids.add(t.carrier.id);
          const cards = await prisma.rateCard.findMany({
            where: { shipperId: ctx.companyId, carrierId: { in: [...ids] } },
            select: { carrierId: true, validTo: true, carrier: { select: { name: true } } },
          });
          for (const c of cards) {
            const to = isoDate(c.validTo);
            if (!to) continue;
            const left = daysUntil(to, today);
            if (left < 0) warnings.push(`The rate card for ${c.carrier.name} expired on ${to}: update it in Masters before relying on Contract.`);
            else if (left <= RATE_CARD_WARN_DAYS) warnings.push(`The rate card for ${c.carrier.name} ends on ${to} (${left} day${left === 1 ? '' : 's'}): a later pickup may not be covered.`);
          }
        }

        const m = t.materials[0];
        const weightT = t.weightKg == null ? null : Number(t.weightKg) / 1000;
        suggestions.push({
          pickup: where(pickup),
          drop: where(drop),
          material: redact(t.material, names),
          packageQty: m?.packageQty ?? null,
          packageUnit: m?.packageUnit ?? null,
          weightTonnes: weightT,
          truckType: t.truckType,
          bodyType: t.bodyType,
          oversized: t.oversized,
          usualReportingTime: t.reportingAt ? new Date(t.reportingAt.getTime() + 330 * 60_000).toISOString().slice(11, 16) : null,
          previousCarrier: previous,
          carriersOnContractToday: contractCarriers,
          canBookAsIs: warnings.length === 0,
          warnings,
        });
      }
      return {
        today,
        note: 'These repeat past shipments. Carriers and rates are looked up again when the booking is prepared; no old price is shown.',
        suggestions,
      };
    },
  },
];
