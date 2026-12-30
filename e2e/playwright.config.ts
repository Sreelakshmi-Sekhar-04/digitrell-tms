import { defineConfig } from '@playwright/test';
import { API_PORT, WEB_PORT, WATI_MOCK_PORT, WATI_MOCK_URL, WATI_TEST_TOKEN, testDatabaseUrl } from './test-env';

// Tests start their own backend (4100) and frontend (3100) against a SEPARATE database
// (<your database>_test). Your normal database and the app on 4000/3000 are never touched.
// The web app is skipped only when every requested project is the API one (`npm run test:api`).
const projects = process.argv.filter((a) => a.startsWith('--project=')).map((a) => a.slice('--project='.length));
const apiOnly = projects.length > 0 && projects.every((p) => p === 'api');

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1, // one shared database
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './global-setup.ts',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000, // a wrong locator fails in 15 s instead of using the whole test timeout
  },
  projects: [
    { name: 'api', testMatch: /.*\.api\.spec\.ts/ },
    // Uses the Chrome already installed on this machine (no browser download).
    { name: 'ui', testMatch: /.*\.ui\.spec\.ts/, use: { channel: 'chrome', viewport: { width: 1440, height: 900 } } },
    { name: 'ui-phone', testMatch: /.*\.phone\.spec\.ts/, use: { channel: 'chrome', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'ui-tablet', testMatch: /.*\.tablet\.spec\.ts/, use: { channel: 'chrome', viewport: { width: 768, height: 1024 } } },
    // Screenshots of key screens for the design check (docs/shipper/screenshots); run with `npm run capture`.
    { name: 'capture', testMatch: /.*\.capture\.ts/, use: { channel: 'chrome', viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    {
      // Local stand-in for Wati; the backend below talks to it. Tests steer it through /__mock/*.
      command: 'npx ts-node --transpile-only ../e2e/mocks/wati-mock.ts', // ts-node comes from the backend
      cwd: '../backend',
      url: `http://localhost:${WATI_MOCK_PORT}/__mock/requests`,
      env: { WATI_MOCK_PORT: String(WATI_MOCK_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx ts-node src/server.ts',
      cwd: '../backend',
      url: `http://localhost:${API_PORT}/health`,
      env: { PORT: String(API_PORT), DATABASE_URL: testDatabaseUrl(), ASSISTANT_FAKE_MODEL: '1', ASSISTANT_RATE_PER_MIN: '1000', PLATFORM_LOGIN_RATE_PER_MIN: '5000', PLATFORM_SHOW_INVITE_LINKS: '1', PLATFORM_INSECURE_COOKIE: '1', ASSISTANT_DAILY_QUOTA: '100000', EWAY_PROVIDER: 'mock', EWAY_MOCK_FAILURES: '1', WATI_API_KEY: 'test-wati-key', WATI_BASE_URL: WATI_MOCK_URL, WATI_WEBHOOK_TOKEN: WATI_TEST_TOKEN, WATI_TPL_TRIP_ASSIGNED: 'trip_assigned', WATI_TPL_TRIP_UPDATE: '', WATI_CHANNEL: '' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    ...(apiOnly
      ? []
      : [{
          command: `npx next dev -p ${WEB_PORT}`,
          cwd: '../frontend',
          url: `http://localhost:${WEB_PORT}/login`,
          env: { NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}/api`, NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? '.next-e2e' },
          reuseExistingServer: false,
          timeout: 180_000,
        }]),
  ],
});
