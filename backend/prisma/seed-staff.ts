/**
 * Dev and test DigitRell staff (docs/admin), with a known password. Called by seed.ts; also runnable alone:
 *   ts-node prisma/seed-staff.ts
 * Never in production unless SEED_STAFF=1 (use `npm run platform:create-admin` for the first real admin), and
 * create-only: a re-run never resets an existing staff password, role, or lockout.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/password';

const STAFF = [
  ['admin@digitrell.test', 'Platform Admin', 'PLATFORM_ADMIN'],
  ['support@digitrell.test', 'Support Desk', 'SUPPORT'],
] as const;

export async function seedStaff(prisma: PrismaClient) {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_STAFF !== '1') {
    console.log('Skipping DigitRell staff: NODE_ENV=production (set SEED_STAFF=1 to force; prefer npm run platform:create-admin).');
    return;
  }
  for (const [email, name, role] of STAFF) {
    const passwordHash = await hashPassword('Platform@1234');
    await prisma.platformUser.upsert({ where: { email }, update: {}, create: { email, name, role, passwordHash, isActive: true } });
  }
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedStaff(prisma)
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
