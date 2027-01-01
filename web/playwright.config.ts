import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the production build served by `vite preview`.
// Pinned to @playwright/test 1.66.1 (Chromium 1260).
export default defineConfig({
  testDir: './e2e',
  // The deployed site gets a short check only; everything else runs here, on made up data.
  testMatch: process.env.E2E_BASE_URL ? '**/*.live.ts' : '**/*.e2e.ts',
  fullyParallel: true,
  // Four browsers finish as fast as Playwright's default (half the cores) with about 40% less
  // memory, so other local jobs keep running. Override with --workers. CI keeps the default.
  workers: process.env.CI ? undefined : 4,
  reporter: [['list']],
  use: {
    // Set by `npm run test:live` to the deployed site.
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173',
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    trace: 'retain-on-failure',
    // Runs against radarek.pl must not count as visits: Cloudflare Web Analytics does not
    // recognise Playwright as a bot, so its script never loads here.
    launchOptions: { args: ['--host-resolver-rules=MAP static.cloudflareinsights.com ~NOTFOUND'] },
  },
  // Each test runs once, on a desktop. Tagged @phone, it runs on a phone too: where the layout,
  // a finger or the small map can change the result. Tagged @phone-only, it runs just there.
  projects: [
    {
      name: 'desktop',
      grepInvert: /@phone-only/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      grep: /@phone/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
