import type { Address } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { MAX_LIST_ITEMS } from '../assistant.constants';
import type { Tool } from '../assistant.types';
import { canonCities } from '../assistant.places';

const KIND_LABEL: Record<string, string> = { PICKUP: 'pickup', DROP: 'drop', BOTH: 'pickup or drop' };
export const OPTION_LIMIT = 8;

/** Lower case, single spaces, and old or alternate city names mapped to the current one (Bangalore = Bengaluru). */
export const norm = (s: string) => canonCities(s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
export const option = (a: Address) => ({ name: a.name, city: a.city });
export const where = (a: Address) => `${a.name}, ${a.city}`;

/** Exact name, else exact city, else a part of the name or city. One match resolves; none or several do not. */
export function matchAddress(list: Address[], text: string): { address?: Address; options: Address[] } {
  const t = norm(text);
  const tiers = [
    list.filter((a) => norm(where(a)) === t || norm(`${a.name} in ${a.city}`) === t),
    list.filter((a) => norm(a.name) === t),
    list.filter((a) => norm(a.city) === t),
    list.filter((a) => norm(a.name).includes(t) || norm(a.city).includes(t)),
  ];
  const hit = tiers.find((m) => m.length > 0) ?? [];
  return hit.length === 1 ? { address: hit[0], options: [] } : { options: hit };
}

export const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

export const BOOKING_TOOLS: Tool[] = [
  {
    spec: {
      name: 'list_addresses',
      description:
        "The company's saved addresses (name, city, whether pickup or drop). Optional query filters by name or city.",
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
    },
    async run(ctx, args) {
      const q = norm(str(args.query));
      const rows = await prisma.address.findMany({
        where: { companyId: ctx.companyId, isActive: true },
        orderBy: { name: 'asc' },
      });
      const found = rows.filter((a) => !q || norm(a.name).includes(q) || norm(a.city).includes(q));
      return {
        total: found.length,
        addresses: found.slice(0, MAX_LIST_ITEMS).map((a) => ({ ...option(a), type: KIND_LABEL[a.kind] ?? a.kind })),
      };
    },
  },
];
