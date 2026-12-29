import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { carrierInclude, identityEditable, toCarrierView } from './carrier.mapper';
import { parseCarrierUpdate, parseNewCarrier } from './carrier.validation';

async function findRow(shipperId: string, carrierId: string) {
  const row = await prisma.shipperCarrier.findUnique({
    where: { shipperId_carrierId: { shipperId, carrierId } },
    include: carrierInclude,
  });
  if (!row) throw notFound('That carrier is not in your carrier list.');
  return row;
}

export async function listCarriers(shipperId: string) {
  const rows = await prisma.shipperCarrier.findMany({
    where: { shipperId },
    include: carrierInclude,
    orderBy: { carrier: { name: 'asc' } },
  });
  return { carriers: rows.map(toCarrierView).sort((a, b) => Number(b.isActive) - Number(a.isActive)) };
}

export async function getCarrier(shipperId: string, carrierId: string) {
  return { carrier: toCarrierView(await findRow(shipperId, carrierId)) };
}

/** True when two stored or typed mobiles are the same number (the last ten digits). */
export const sameMobile = (a: string | null, b: string) => !!a && a.replace(/\D/g, '').slice(-10) === b.replace(/\D/g, '').slice(-10);

/**
 * Ids of the carriers with exactly these names, ignoring case. Compared with lower() = lower(): Prisma's
 * case-insensitive `equals` is an ILIKE, where a typed % or _ would match other companies' names.
 */
export async function carrierIdsNamed(db: Prisma.TransactionClient, names: string[]) {
  if (!names.length) return [];
  const wanted = Prisma.join(names.map((n) => Prisma.sql`lower(btrim(${n}))`));
  const rows = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "Company" WHERE type::text = 'CARRIER' AND lower(btrim(name)) IN (${wanted})`;
  return rows.map((r) => r.id);
}

/**
 * The carrier company this name and mobile point to, or null for a new one. Throws when it is already listed,
 * or when the mobile belongs to a carrier of another name (we don't guess which is right).
 */
async function matchCarrier(db: Prisma.TransactionClient, shipperId: string, name: string, phone: string) {
  const named = await carrierIdsNamed(db, [name]);
  const hits = await db.company.findMany({
    where: { type: 'CARRIER', OR: [{ id: { in: named } }, { phone }] },
    include: { listedBy: { where: { shipperId } } },
  });
  const sameName = hits.filter((h) => named.includes(h.id));
  const byName = sameName.find((h) => sameMobile(h.phone, phone)) ?? sameName[0];
  if (byName?.listedBy.length) {
    throw conflict(`${byName.name} is already in your carrier list.`, {
      name: 'This carrier is already in your list. Edit it there.',
    });
  }
  const other = hits.find((h) => !named.includes(h.id) && sameMobile(h.phone, phone));
  if (other && !(byName && sameMobile(byName.phone, phone))) {
    if (other.listedBy.length) {
      throw conflict(`${other.name} is already in your carrier list.`, {
        phone: `This number belongs to ${other.name}, already in your list.`,
      });
    }
    throw conflict(`This number belongs to ${other.name}.`, {
      phone: `This number belongs to ${other.name}. Use that name to add them.`,
    });
  }
  return byName ?? null;
}

/**
 * Adds a carrier to the shipper's list (the single-record form and bulk upload share this). A carrier
 * already on DigitRell (same name or owner's mobile) is listed as is, not duplicated. When its mobile differs
 * from the one typed, the carrier's record is left alone (and its number is not told); the typed number is kept
 * as this shipper's contact mobile if that is blank. Name and phone must already be validated.
 */
export async function addToCarrierList(
  user: { id: string; companyId: string },
  name: string,
  phone: string,
  details: Record<string, string | number | null | boolean>,
) {
  const shipperId = user.companyId;
  const existing = await matchCarrier(prisma, shipperId, name, phone);

  let added: { carrierId: string; mobileDiffered: boolean; notice?: string };
  try {
    added = await prisma.$transaction(async (tx) => {
      // Lock the matched company (a rename locks it too), then match again so a change in the gap links nothing.
      if (existing) await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${existing.id} FOR UPDATE`;
      const now = await matchCarrier(tx, shipperId, name, phone);
      if (now?.id !== existing?.id) {
        const message = "That carrier's details changed while you were adding it. Please try again.";
        throw conflict(message, { name: message });
      }
      const c = now ?? (await tx.company.create({ data: { name, phone, type: 'CARRIER', status: 'INVITED' } }));
      const differs = !!now && !sameMobile(now.phone, phone);
      const contactPhone = differs ? details.contactPhone || phone : details.contactPhone;
      await tx.shipperCarrier.create({
        data: { shipperId, carrierId: c.id, ...details, ...(contactPhone ? { contactPhone: String(contactPhone) } : {}) },
      });
      return {
        carrierId: c.id,
        mobileDiffered: differs,
        notice: differs
          ? `${c.name} is already on DigitRell, so it was listed with its existing record. The mobile number you typed was not used to change it${
              sameMobile(String(contactPhone), phone) ? '; it is saved as their contact mobile in your list.' : ' and was not saved.'
            }`
          : undefined,
      };
    });
  } catch (err) {
    // Listed by a concurrent request between the check above and the insert.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw conflict(`${name} is already in your carrier list.`, {
        name: 'This carrier is already in your list. Edit it there.',
      });
    }
    throw err;
  }
  await audit(user.id, existing ? 'CARRIER_LISTED' : 'CARRIER_INVITED', {
    id: added.carrierId,
    name: existing?.name ?? name,
    byShipper: shipperId,
    // A flag only: the typed number is never written to the log.
    ...(added.mobileDiffered ? { typedMobileDiffered: true } : {}),
  });
  return { carrierId: added.carrierId, notice: added.notice, alreadyOnDigitRell: !!existing };
}

/** Adds a carrier from the single-record form. */
export async function addCarrier(shipperId: string, actorId: string, body: Record<string, unknown>) {
  const { name, phone, details } = parseNewCarrier(body);
  const { carrierId, alreadyOnDigitRell, notice } = await addToCarrierList(
    { id: actorId, companyId: shipperId },
    name,
    phone,
    details,
  );
  return { carrier: toCarrierView(await findRow(shipperId, carrierId)), alreadyOnDigitRell, ...(notice ? { notice } : {}) };
}

/**
 * Renames the carrier company or changes its mobile. The company row is locked (as platform approval
 * does) and the rule re-checked, so a shipper can never overwrite what staff have just verified.
 */
async function changeIdentity(
  tx: Prisma.TransactionClient,
  shipperId: string,
  carrierId: string,
  identity: { name?: string; phone?: string },
) {
  await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${carrierId} FOR UPDATE`;
  const company = await tx.company.findUniqueOrThrow({
    where: { id: carrierId },
    select: {
      name: true,
      phone: true,
      status: true,
      listedBy: { select: { shipperId: true } },
      users: carrierInclude.carrier.select.users,
    },
  });
  if (!identityEditable(company, shipperId)) {
    const message = "The name and owner's mobile can no longer be changed here. Reload to see the current details.";
    throw conflict(message, {
      ...(identity.name ? { name: message } : {}),
      ...(identity.phone ? { phone: message } : {}),
    });
  }
  await tx.company.update({ where: { id: carrierId }, data: identity });
  return {
    companyId: carrierId,
    before: { name: company.name, phone: company.phone },
    after: { name: identity.name ?? company.name, phone: identity.phone ?? company.phone },
  };
}

export async function updateCarrier(
  shipperId: string,
  actorId: string,
  carrierId: string,
  body: Record<string, unknown>,
) {
  const current = await findRow(shipperId, carrierId);
  const { details, identity } = parseCarrierUpdate(body, current);
  if (identity.name || identity.phone) {
    const named = identity.name ? await carrierIdsNamed(prisma, [identity.name]) : [];
    const dup = await prisma.company.findFirst({
      where: {
        type: 'CARRIER',
        id: { not: current.carrierId },
        OR: [
          ...(named.length ? [{ id: { in: named } }] : []),
          ...(identity.phone ? [{ phone: identity.phone }] : []),
        ],
      },
    });
    if (dup) {
      throw badRequest(
        'Please fix the highlighted fields.',
        named.includes(dup.id)
          ? { name: `${dup.name} is already registered.` }
          : { phone: `This number belongs to ${dup.name}.` },
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    const identityChange =
      identity.name || identity.phone ? await changeIdentity(tx, shipperId, current.carrierId, identity) : {};
    await tx.shipperCarrier.update({
      where: { shipperId_carrierId: { shipperId, carrierId: current.carrierId } },
      data: details,
    });
    await audit(
      actorId,
      'CARRIER_UPDATED',
      { id: current.carrierId, changes: [...Object.keys(details), ...Object.keys(identity)], ...identityChange },
      {},
      tx,
    );
  });
  return { carrier: toCarrierView(await findRow(shipperId, current.carrierId)) };
}
