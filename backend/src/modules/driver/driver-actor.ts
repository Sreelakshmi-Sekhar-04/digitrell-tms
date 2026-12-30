import { prisma } from '../../lib/prisma';

/** Audit actor of a driver acting on WhatsApp (no User row): `whatsapp:driver:<driverId>`. */
export const WHATSAPP_DRIVER_ACTOR = 'whatsapp:driver:';

export const whatsappActor = (driverId: string) => `${WHATSAPP_DRIVER_ACTOR}${driverId}`;

/**
 * Names for the WhatsApp driver actors among `actors`, keyed by actor. With `carrierId`, only that carrier's drivers
 * (a carrier never names another carrier's driver).
 */
export async function whatsappDriverNames(actors: Iterable<string>, carrierId?: string): Promise<Map<string, string>> {
  const ids = [...new Set([...actors].filter((a) => a.startsWith(WHATSAPP_DRIVER_ACTOR)).map((a) => a.slice(WHATSAPP_DRIVER_ACTOR.length)))];
  if (!ids.length) return new Map();
  const drivers = await prisma.driver.findMany({ where: { id: { in: ids }, ...(carrierId ? { carrierId } : {}) }, select: { id: true, name: true } });
  return new Map(drivers.map((d) => [whatsappActor(d.id), d.name]));
}
