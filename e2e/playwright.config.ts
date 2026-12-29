import { defineConfig } from '@playwright/test';
import { API_PORT, WEB_PORT, testDatabaseUrl } from './test-env';

// Tests start their own backend (4100) and frontend (3100) against a SEPARATE database
// (<your database>_test). Your normal database and the app on 4000/3000 are never touched.
// The web app is skipped only when every requested project is the API one (`npm run test:api`).
const projects = process.argv.filter((a) => a.startsWith('--project=')).map((a) => a.slice('--project='.length));
// E2E_PROD=1 serves the web app from a production build (slower to start; no on-demand compiles, so no
// missing dev chunks mid-test). The default stays `next dev`.
const prod = process.env.E2E_PROD === '1';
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
      command: 'npx ts-node src/server.ts',
      cwd: '../backend',
      url: `http://localhost:${API_PORT}/health`,
      env: { PORT: String(API_PORT), DATABASE_URL: testDatabaseUrl(), ASSISTANT_FAKE_MODEL: '1', ASSISTANT_RATE_PER_MIN: '1000', PLATFORM_LOGIN_RATE_PER_MIN: '5000', PLATFORM_SHOW_INVITE_LINKS: '1', PLATFORM_INSECURE_COOKIE: '1', ASSISTANT_DAILY_QUOTA: '100000', EWAY_PROVIDER: 'mock', EWAY_MOCK_FAILURES: '1' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    ...(apiOnly
      ? []
      : [{
          command: prod ? `npx next build && npx next start -p ${WEB_PORT}` : `npx next dev -p ${WEB_PORT}`,
          cwd: '../frontend',
          url: `http://localhost:${WEB_PORT}/login`,
          env: { NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}/api`, NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? '.next-e2e' },
          reuseExistingServer: false,
          timeout: prod ? 600_000 : 180_000,
        }]),
  ],
});
