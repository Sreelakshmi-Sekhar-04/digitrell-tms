import { asyncHandler } from '../../utils/async-handler';
import { watiConfig, watiGet } from '../../lib/wati';

interface ChannelOut {
  id: string;
  name: string | null;
  phone: string | null;
  isDefault: boolean;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null);

/** The /channels shape is not fully documented: accept `channels` or a bare array, and either field spelling. */
function mapChannels(data: unknown): ChannelOut[] {
  const list = Array.isArray(data) ? data : Array.isArray((data as { channels?: unknown })?.channels) ? (data as { channels: unknown[] }).channels : [];
  return list
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .map((c) => ({
      id: str(c.id) ?? '',
      name: str(c.name),
      phone: str(c.phone_number) ?? str(c.phone),
      isDefault: c.is_default === true || c.isDefault === true,
    }));
}

/** GET /api/platform/integrations/wati/test: a connection check for platform admins. Reveals no key or token. */
export const testConnection = asyncHandler(async (_req, res) => {
  const note = 'Connection check only. It does not prove a message can be delivered.';
  const cfg = watiConfig();
  if (!cfg.ok) return void res.json({ configured: false, problem: cfg.problem, ok: false, httpStatus: 0, error: 'NOT_CONFIGURED', channels: [], note });
  const r = await watiGet<unknown>('/channels');
  res.json({ configured: true, problem: null, ok: r.ok, httpStatus: r.status, error: r.error, channels: r.ok ? mapChannels(r.data) : [], note });
});
