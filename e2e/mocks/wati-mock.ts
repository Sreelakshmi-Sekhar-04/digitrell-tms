import http from 'http';
import { randomUUID } from 'crypto';

/**
 * Local stand-in for Wati API v3, for the e2e suites. Plain Node http: `npx ts-node mocks/wati-mock.ts`.
 * Port: WATI_MOCK_PORT (default 4191). Requires `Authorization: Bearer test-wati-key`.
 * Control endpoints: GET /__mock/requests?since=<iso>, POST /__mock/reset, POST /__mock/next, PUT /__mock/files/:messageId.
 */
const PORT = Number(process.env.WATI_MOCK_PORT ?? 4191);
const KEY = 'test-wati-key';
const P = '/api/ext/v3';

interface Recorded { at: string; method: string; path: string; query: Record<string, string>; hasAuth: boolean; body: unknown }
interface Canned { path: string; status: number; body?: unknown; delayMs?: number; bodyDelayMs?: number; headers?: Record<string, string>; times: number }

let requests: Recorded[] = [];
let queue: Canned[] = [];
const files = new Map<string, { mimeType: string; base64: string }>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const readBody = (req: http.IncomingMessage) =>
  new Promise<string>((resolve) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => resolve(b));
  });
function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function defaultResponse(method: string, path: string): { status: number; body: unknown } {
  if (method === 'GET' && path === `${P}/channels`)
    return { status: 200, body: { channels: [{ id: 'ch1', name: 'Default', phone_number: '919000000000', is_default: true }] } };
  if (method === 'POST' && path === `${P}/messageTemplates/send`) return { status: 200, body: { success: true, broadcast_id: 'b1', recipients: [] } };
  if (method === 'POST' && (path === `${P}/conversations/messages/text` || path === `${P}/conversations/messages/interactive`))
    return { status: 200, body: { message: { id: randomUUID(), status: 'SENT' } } };
  if (method === 'GET' && path === `${P}/messageTemplates`)
    return { status: 200, body: { messageTemplates: [{ id: 't1', elementName: 'trip_assigned', status: 'APPROVED', category: 'UTILITY', language: { key: 'en' } }] } };
  return { status: 404, body: { error: 'not found' } };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const raw = await readBody(req);
  let json: unknown = null;
  try { json = raw ? JSON.parse(raw) : null; } catch { json = raw; }

  if (path.startsWith('/__mock/')) {
    if (req.method === 'GET' && path === '/__mock/requests') {
      const since = url.searchParams.get('since');
      return send(res, 200, { requests: since ? requests.filter((r) => r.at >= since) : requests });
    }
    if (req.method === 'POST' && path === '/__mock/reset') { requests = []; queue = []; files.clear(); return send(res, 200, { ok: true }); }
    if (req.method === 'POST' && path === '/__mock/next') {
      const b = json as Omit<Canned, 'times'> & { times?: number };
      queue.push({ ...b, times: b.times ?? 1 });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'PUT' && path.startsWith('/__mock/files/')) {
      files.set(decodeURIComponent(path.slice('/__mock/files/'.length)), json as { mimeType: string; base64: string });
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'unknown control path' });
  }

  const hasAuth = req.headers.authorization === `Bearer ${KEY}`;
  requests.push({ at: new Date().toISOString(), method: req.method ?? '', path, query: Object.fromEntries(url.searchParams), hasAuth, body: json });

  const idx = queue.findIndex((c) => path.startsWith(c.path) || path.startsWith(`${P}${c.path}`));
  if (idx >= 0) {
    const c = queue[idx];
    if (--c.times <= 0) queue.splice(idx, 1);
    if (c.delayMs) await sleep(c.delayMs);
    if (c.bodyDelayMs) {
      // Headers and the first bytes now, the rest after the delay: a body that stalls.
      res.writeHead(c.status, { 'Content-Type': 'application/octet-stream', ...c.headers });
      res.write('x');
      await sleep(c.bodyDelayMs);
      return void res.end('y');
    }
    return send(res, c.status, c.body, c.headers);
  }
  if (!hasAuth) return send(res, 401, { error: 'unauthorized' });

  const fileMatch = path.startsWith(`${P}/conversations/messages/file/`);
  if (req.method === 'GET' && fileMatch) {
    const f = files.get(decodeURIComponent(path.slice(`${P}/conversations/messages/file/`.length)));
    if (!f) return send(res, 404, { error: 'no such file' });
    res.writeHead(200, { 'Content-Type': f.mimeType });
    return void res.end(Buffer.from(f.base64, 'base64'));
  }
  const d = defaultResponse(req.method ?? '', path);
  send(res, d.status, d.body);
});

server.listen(PORT, () => console.log(`wati mock listening on ${PORT}`));
