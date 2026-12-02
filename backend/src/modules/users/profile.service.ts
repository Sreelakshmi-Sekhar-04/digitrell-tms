import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { DEFAULT_PREFS } from './profile.constants';
import { parseMessagePrefs } from './profile.validation';

export async function getMessages(userId: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return {
    messages: {
      language: u.language,
      quietHours: u.quietHours ?? '',
      prefs: { ...DEFAULT_PREFS, ...((u.notifyPrefs ?? {}) as object) },
    },
  };
}

export async function updateMessages(userId: string, body: Record<string, unknown>) {
  const { language, quiet, prefs } = parseMessagePrefs(body);
  const u = await prisma.user.update({
    where: { id: userId },
    data: { language, quietHours: quiet || null, notifyPrefs: prefs as Prisma.InputJsonValue },
  });
  await audit(userId, 'MESSAGE_PREFS_UPDATED', { language, quiet: quiet || null });
  return { messages: { language: u.language, quietHours: u.quietHours ?? '', prefs } };
}
