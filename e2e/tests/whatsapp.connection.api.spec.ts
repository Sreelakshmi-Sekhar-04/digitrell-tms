import { execFileSync } from 'child_process';
import path from 'path';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin } from './helpers';
import { mockNext, mockRequests, mockReset } from './whatsapp.mock';

const URL_TEST = `${API_URL}/platform/integrations/wati/test`;
const NOTE = 'Connection check only. It does not prove a message can be delivered.';

/** Signs in as the seeded platform admin in a context with its own cookie jar. */
async function adminContext(playwright: { request: { newContext: () => Promise<APIRequestContext> } }) {
  const ctx = await playwright.request.newContext();
  const res = await ctx.post(`${API_URL}/platform/auth/login`, { data: { email: 'admin@digitrell.test', password: 'Platform@1234' } });
  expect(res.status(), await res.text()).toBe(200);
  return ctx;
}

test.describe('Wati connection test (platform admin)', () => {
  test.beforeEach(async ({ request }) => {
    await mockReset(request);
  });

  test('connection ok lists channels', async ({ playwright, request }) => {
    const admin = await adminContext(playwright);
    const res = await admin.get(URL_TEST);
    expect(res.status()).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body).toMatchObject({ configured: true, problem: null, ok: true, httpStatus: 200, error: null, note: NOTE });
    expect(body.channels).toHaveLength(1);
    expect(body.channels[0]).toMatchObject({ id: 'ch1', isDefault: true });
    expect(text).not.toContain('test-wati-key');
    expect(text).not.toContain('Bearer');
    const seen = (await mockRequests(request)).filter((r) => r.path === '/api/ext/v3/channels');
    expect(seen).toHaveLength(1);
    expect(seen[0].hasAuth).toBe(true);
  });

  test('wati 401 reported safely', async ({ playwright, request }) => {
    const admin = await adminContext(playwright);
    await mockNext(request, { path: '/channels', status: 401, body: { error: 'nope' } });
    const body = await (await admin.get(URL_TEST)).json();
    expect(body).toMatchObject({ ok: false, httpStatus: 401, error: 'HTTP_401', channels: [] });
  });

  test('429 retried with Retry-After then ok', async ({ playwright, request }) => {
    const admin = await adminContext(playwright);
    await mockNext(request, { path: '/channels', status: 429, headers: { 'Retry-After': '1' }, times: 1 });
    const started = Date.now();
    const body = await (await admin.get(URL_TEST)).json();
    expect(body.ok).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    expect((await mockRequests(request)).filter((r) => r.path === '/api/ext/v3/channels')).toHaveLength(2);
  });

  test('timeout reported', async ({ playwright, request }) => {
    test.setTimeout(60_000);
    const admin = await adminContext(playwright);
    await mockNext(request, { path: '/channels', status: 200, delayMs: 9000, times: 3 });
    const body = await (await admin.get(URL_TEST, { timeout: 50_000 })).json();
    expect(body).toMatchObject({ ok: false, httpStatus: 0, error: 'TIMEOUT' });
  });

  test('tenant user refused', async ({ request }) => {
    const token = await apiLogin(request, USERS.carrier);
    const res = await request.get(URL_TEST, { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status()).toBe(401);
  });
});

/** Runs watiConfig() and one watiPost with the given env, in a fresh process with no database. */
function configCheck(env: Record<string, string>) {
  const backend = path.join(__dirname, '..', '..', 'backend');
  const code = "const w=require('./src/lib/wati');(async()=>{const c=w.watiConfig();const r=await w.watiPost('/x',{});console.log(JSON.stringify({problem:c.ok?null:c.problem,error:r.error}))})()";
  const out = execFileSync(process.execPath, [path.join(backend, 'node_modules', 'ts-node', 'dist', 'bin.js'), '-T', '-e', code], {
    cwd: backend,
    env: { ...process.env, WATI_API_KEY: 'k', WATI_BASE_URL: 'https://h', NODE_ENV: 'test', EWAY_PROVIDER: 'mock', EWAY_ALLOW_MOCK_IN_PROD: 'true', ...env },
    stdio: 'pipe',
  }).toString().trim().split('\n').pop()!;
  return JSON.parse(out) as { problem: string | null; error: string | null };
}

test.describe('Wati config validation (no database)', () => {
  test('missing key is MISSING_KEY and NOT_CONFIGURED', () => {
    expect(configCheck({ WATI_API_KEY: '' })).toEqual({ problem: 'MISSING_KEY', error: 'NOT_CONFIGURED' });
  });
  test('a base URL with a path is BAD_URL', () => {
    expect(configCheck({ WATI_BASE_URL: 'https://h/api' }).problem).toBe('BAD_URL');
  });
  test('http in production is BAD_URL', () => {
    expect(configCheck({ NODE_ENV: 'production', WATI_BASE_URL: 'http://h' }).problem).toBe('BAD_URL');
  });
});
