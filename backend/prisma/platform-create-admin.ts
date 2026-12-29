/**
 * One-off: creates the first DigitRell platform admin (use this instead of the dev seed in production).
 *   npm run platform:create-admin
 * Asks for email, name and a password of 12+ characters (typed hidden, never logged). Refuses an email that already exists.
 */
import 'dotenv/config';
import readline from 'readline';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/password';
import { PLATFORM_MIN_PASSWORD } from '../src/modules/platform/platform.constants';

const prisma = new PrismaClient();
let muted = false;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = function (s: string) {
  if (!muted || s === '\r\n' || s === '\n') process.stdout.write(s);
};
const ask = (q: string, hidden = false) =>
  new Promise<string>((resolve) => {
    process.stdout.write(q);
    muted = hidden;
    rl.question('', (a) => {
      muted = false;
      resolve(a.trim());
    });
  });

async function main() {
  const email = (await ask('Admin email: ')).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That is not an email address.');
  if (await prisma.platformUser.findUnique({ where: { email } })) throw new Error('A staff member with this email already exists. Nothing changed.');
  const name = await ask('Full name: ');
  if (!name) throw new Error('Name is required.');
  const password = await ask(`Password (${PLATFORM_MIN_PASSWORD}+ characters, hidden): `, true);
  if (password.length < PLATFORM_MIN_PASSWORD) throw new Error(`Password must be at least ${PLATFORM_MIN_PASSWORD} characters.`);
  if (password !== (await ask('Repeat password: ', true))) throw new Error('The passwords do not match.');
  await prisma.platformUser.create({ data: { email, name, role: 'PLATFORM_ADMIN', passwordHash: await hashPassword(password), isActive: true } });
  console.log(`Created platform admin ${email}.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl.close();
    await prisma.$disconnect();
  });
