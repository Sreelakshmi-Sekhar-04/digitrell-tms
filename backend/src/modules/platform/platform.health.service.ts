import { prisma } from '../../lib/prisma';

/** Platform health (read-only): counts and statuses only. No environment values, connection strings, tokens or customer data. */
const IST_MS = 330 * 60_000;
const startOfIstDay = () => new Date(Math.floor((Date.now() + IST_MS) / 86_400_000) * 86_400_000 - IST_MS);

export async function platformHealth() {
  const t0 = Date.now();
  let db = { up: false, latencyMs: 0 };
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = { up: true, latencyMs: Date.now() - t0 };
  } catch {
    return { api: { up: true }, db, checkedAt: new Date() };
  }
  const now = new Date();
  const since = new Date(Date.now() - 24 * 3600_000);
  const [mig, companies, tenantSessions, staffSessions, tripsToday, unread, lockouts, locked, failing] = await Promise.all([
    prisma.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 1`.catch(() => []),
    prisma.company.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.session.count({ where: { expiresAt: { gt: now } } }),
    prisma.platformSession.count({ where: { expiresAt: { gt: now } } }),
    prisma.trip.count({ where: { createdAt: { gte: startOfIstDay() } } }),
    prisma.notification.count({ where: { readAt: null } }),
    prisma.auditLog.count({ where: { actorType: 'PLATFORM', action: 'PLATFORM_LOGIN_LOCKED', createdAt: { gte: since } } }),
    prisma.platformUser.count({ where: { lockedUntil: { gt: now } } }),
    prisma.platformUser.count({ where: { failedLogins: { gt: 0 } } }),
  ]);
  const [failedMigrations] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`.catch(() => [{ n: 0n }]);
  return {
    api: { up: true },
    db,
    migration: { latest: mig[0]?.migration_name ?? null, appliedAt: mig[0]?.finished_at ?? null, failed: Number(failedMigrations?.n ?? 0) },
    companiesByStatus: Object.fromEntries(companies.map((c) => [c.status, c._count._all])),
    activeSessions: { customers: tenantSessions, staff: staffSessions },
    tripsToday,
    pendingNotifications: unread,
    failedLogins24h: {
      staffLockouts: lockouts,
      staffLockedNow: locked,
      staffWithRecentFailures: failing,
      note: 'Customer sign-in failures are held in memory by the API and are not stored, so they are not counted here.',
    },
    checkedAt: now,
  };
}
