import { defineConfig } from 'playwright/test';

/* E2E config. The app is a static ES-module site with no build step, so the
   web server is just python's http.server on port 8123 (an origin the edge
   functions' CORS list already allows for local work).

   Locally, point CHROMIUM_PATH at a system Chromium if the Playwright-managed
   download isn't present (e.g. CHROMIUM_PATH=/opt/pw-browsers/chromium, the
   sandbox's stable launcher). CI installs the matching browser instead. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    baseURL: 'http://localhost:8123',
    /* The 3D view's first-time guide lies over the drawing, and most specs
       press the drawing. The one about the guide starts with empty storage. */
    storageState: { cookies: [], origins: [8123, 8124].map((port) => ({
      origin: `http://localhost:${port}`, localStorage: [{ name: 'tm_v3d_guide', value: '1' }],
    })) },
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,
    },
  },
  webServer: [{
    command: 'python3 -m http.server 8123',
    port: 8123,
    reuseExistingServer: !process.env.CI,
  }, {
    // The deploy artifact, after scripts/build-site.sh rewrites it. The source
    // tree never shows what the inliner did (built-site.spec.mjs says why).
    command: 'bash scripts/build-site.sh _site && python3 -m http.server 8124 -d _site',
    port: 8124,
    reuseExistingServer: !process.env.CI,
  }],
});
