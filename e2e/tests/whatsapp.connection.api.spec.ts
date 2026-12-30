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
