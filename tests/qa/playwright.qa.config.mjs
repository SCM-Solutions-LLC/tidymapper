import { defineConfig } from 'playwright/test';

/* The automated full-site QA pass (tests/qa/README.md). Not part of CI: it
   walks every case in the QA plan at three screen sizes, about 200 runs, and
   writes a results log rather than gating a merge. Run with
     CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test -c tests/qa/playwright.qa.config.mjs

   Every Supabase call is answered inside the browser (spaces.spec.mjs), so a
   run never spends the hourly photo-analysis limit or writes telemetry. */
const touch = { isMobile: true, hasTouch: true };
export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  fullyParallel: true,
  workers: process.env.QA_WORKERS ? Number(process.env.QA_WORKERS) : 4,
  reporter: [['list'], ['json', { outputFile: '../../qa-results/report.json' }]],
  outputDir: '../../qa-results/artifacts',
  use: {
    baseURL: 'http://localhost:8125',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, ...touch } },
    { name: 'ipad', use: { viewport: { width: 820, height: 1180 }, ...touch } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: 'python3 -m http.server 8125',
    cwd: '../..',
    port: 8125,
    reuseExistingServer: true,
  },
});
